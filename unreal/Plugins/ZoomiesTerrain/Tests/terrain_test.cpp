// Checks the terrain's plain C++ with made-up ground. See run.sh.
#include <arpa/inet.h>
#include <atomic>
#include <cassert>
#include <chrono>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <fstream>
#include <future>
#include <iterator>
#include <set>
#include <sys/socket.h>
#include <unistd.h>

#include "LoopbackServer.h"
#include "TerrainService.h"
#include "ZoomiesGeo.h"

using namespace ZoomiesTerrain;

static int Failures = 0;
#define CHECK(What) do { if (!(What)) { std::printf("FAILED line %d: %s\n", __LINE__, #What); ++Failures; } } while (0)

/** A height as the elevation pictures hold it. */
static void Paint(std::uint8_t* P, double Height)
{
	const int Value = int(std::lround((Height + 32768.0) * 256.0));
	P[0] = std::uint8_t(Value >> 16); P[1] = std::uint8_t(Value >> 8); P[2] = std::uint8_t(Value);
}

/** Smooth hills, the same from every zoom. */
static double Hills(double Lat, double Lon) { return 1500.0 + 1000.0 * std::sin(Lat * 3.0) * std::cos(Lon * 2.0); }

static FPixels Picture(const FPictureKey& Key, const std::function<double(double, double)>& Height)
{
	FPixels Out;
	Out.BytesPerPixel = 3;
	Out.Bytes.resize(Edge * Edge * 3);
	for (int J = 0; J < Edge; ++J) for (int I = 0; I < Edge; ++I)
	{
		const double World = double(1 << Key.Zoom), Lon = (Key.X + (I + 0.5) / Edge) / World * 360.0 - 180.0;
		const double Lat = std::atan(std::sinh(Zoomies::Pi * (1.0 - 2.0 * (Key.Y + (J + 0.5) / Edge) / World))) / Zoomies::Radians;
		Paint(&Out.Bytes[(J * Edge + I) * 3], Height(Lat, Lon));
	}
	return Out;
}

struct FCorner { double Lat, Lon, Height; };
struct FMesh { std::vector<FCorner> Corners; std::vector<int> Indices; std::vector<int> Sides[4]; std::size_t Used = 0; };

/** Reads a mesh by the letter of the format. */
static FMesh Decode(const std::vector<std::uint8_t>& Bytes, const FTile& Tile)
{
	std::size_t At = 0;
	const auto Take = [&](auto& Value) { std::memcpy(&Value, &Bytes.at(At + sizeof(Value) - 1) - (sizeof(Value) - 1), sizeof(Value)); At += sizeof(Value); };
	double Skip; float Low, High; std::uint32_t Count;
	for (int I = 0; I < 3; ++I) Take(Skip);
	Take(Low); Take(High);
	for (int I = 0; I < 7; ++I) Take(Skip);
	Take(Count);
	std::vector<int> Streams[3];
	for (auto& Stream : Streams)
	{
		int Value = 0;
		for (std::uint32_t I = 0; I < Count; ++I) { std::uint16_t V; Take(V); Value += (V >> 1) ^ -(V & 1); Stream.push_back(Value); }
	}
	FMesh Out;
	const double Size = 180.0 / (1 << Tile.Level), West = -180.0 + Tile.X * Size, South = -90.0 + Tile.Y * Size;
	for (std::uint32_t I = 0; I < Count; ++I) Out.Corners.push_back({ South + Streams[1][I] / 32767.0 * Size, West + Streams[0][I] / 32767.0 * Size, Low + Streams[2][I] / 32767.0 * (High - Low) });
	std::uint32_t Triangles; Take(Triangles);
	int Highest = 0;
	for (std::uint32_t I = 0; I < Triangles * 3; ++I) { std::uint16_t Code; Take(Code); Out.Indices.push_back(Highest - Code); if (!Code) ++Highest; }
	for (auto& Side : Out.Sides) { std::uint32_t N; Take(N); for (std::uint32_t I = 0; I < N; ++I) { std::uint16_t V; Take(V); Side.push_back(V); } }
	std::uint8_t Kind; std::uint32_t Length;
	Take(Kind); Take(Length);
	CHECK(Kind == 1 && Length == Count * 2);
	Out.Used = At + Length;
	return Out;
}

static void TestSeas(const FSeas& Seas)
{
	CHECK(Seas.Floor(0, -30) == 0);          // the Atlantic
	CHECK(Seas.Floor(56, 3) == 0);           // the North Sea
	CHECK(Seas.Floor(0, 180) == 0 && Seas.Floor(0, -180) == 0);
	CHECK(std::abs(Seas.Floor(40, 51) + 29) < 1e-9);  // the Caspian
	CHECK(Seas.Floor(31.5, 35.5) < -430);    // the Dead Sea
	CHECK(Seas.Floor(36.24, -116.82) < -90); // Death Valley
	CHECK(Seas.Floor(33.3, -115.85) < -75);  // the Salton Sea
	CHECK(Seas.Floor(42.5, -87) == FSeas::Lowest);
	CHECK(Seas.Floor(-89.99, 10) <= 0 && Seas.Floor(89.99, 10) == 0);

	const auto Sheet = ReadSheet({ 6, 31, 20 }, Picture({ 6, 31, 20 }, [](double, double) { return -40.0; }).Bytes.data(), 3, Seas);
	float Low = 0, High = -1000;
	for (const float H : Sheet) { Low = std::min(Low, H); High = std::max(High, H); }
	CHECK(Low >= -40.01f && High <= 0);
}

static void TestMesh(const FSeas& Seas)
{
	std::map<FPictureKey, FSheet> Sheets;
	const FFind Find = [&](const FPictureKey& Key) -> const FSheet*
	{
		auto& Sheet = Sheets[Key];
		if (Sheet.empty()) Sheet = ReadSheet(Key, Picture(Key, Hills).Bytes.data(), 3, Seas);
		return &Sheet;
	};
	const FSeaLevel Level = [](double Lat, double) { return Lat / 10.0; };

	for (const FTile& Tile : { FTile{ 15, 39000, 23000 }, FTile{ 9, 700, 380 }, FTile{ 2, 5, 2 }, FTile{ 0, 1, 0 }, FTile{ 10, 0, 1023 }, FTile{ 12, 8191, 1500 } })
	{
		CHECK(Tile.IsOnEarth());
		std::set<FPictureKey> Asked;
		const auto Bytes = MakeMesh(Tile, [&](const FPictureKey& Key) { Asked.insert(Key); return Find(Key); }, Level);
		const auto Listed = SheetsFor(Tile);
		CHECK(Asked == std::set<FPictureKey>(Listed.begin(), Listed.end()));
		CHECK(Listed.size() < 40);
		const FMesh Mesh = Decode(Bytes, Tile);
		CHECK(Mesh.Used == Bytes.size());
		CHECK(Mesh.Corners.size() == 65 * 65 && Mesh.Indices.size() == 64 * 64 * 6);
		double Worst = 0, Area = 0;
		for (const FCorner& C : Mesh.Corners) if (std::abs(C.Lat) < 84 && Tile.Level > 5 && C.Lat > -59) Worst = std::max(Worst, std::abs(C.Height - Hills(C.Lat, C.Lon) - C.Lat / 10.0));
		CHECK(Worst < 3.0);
		for (std::size_t I = 0; I < Mesh.Indices.size(); I += 3)
		{
			const FCorner &A = Mesh.Corners.at(Mesh.Indices[I]), &B = Mesh.Corners.at(Mesh.Indices[I + 1]), &C = Mesh.Corners.at(Mesh.Indices[I + 2]);
			const double Twice = (B.Lon - A.Lon) * (C.Lat - A.Lat) - (C.Lon - A.Lon) * (B.Lat - A.Lat);
			if (Twice <= 0) { CHECK(!"a triangle faces down"); break; }
			Area += Twice / 2;
		}
		CHECK(std::abs(Area / std::pow(180.0 / (1 << Tile.Level), 2) - 1) < 1e-6);
		for (const int I : Mesh.Sides[0]) CHECK(std::abs(Mesh.Corners[I].Lon - (-180.0 + Tile.X * 180.0 / (1 << Tile.Level))) < 1e-9);
		for (const int I : Mesh.Sides[3]) CHECK(std::abs(Mesh.Corners[I].Lat - (-90.0 + (Tile.Y + 1) * 180.0 / (1 << Tile.Level))) < 1e-9);
	}

	// Neighbours meet.
	const FMesh West = Decode(MakeMesh({ 14, 20000, 11000 }, Find, Level), { 14, 20000, 11000 }), East = Decode(MakeMesh({ 14, 20001, 11000 }, Find, Level), { 14, 20001, 11000 });
	for (int I = 0; I < 65; ++I) CHECK(std::abs(West.Corners[West.Sides[2][I]].Height - East.Corners[East.Sides[0][I]].Height) < 0.02);

	CHECK(std::abs(AltitudeAt(46.0, 7.7, Find) - Hills(46.0, 7.7)) < 0.05);
	CHECK(std::abs(AltitudeAt(-90, 100, Find) - 2835) < 1e-6);
	CHECK(std::abs(AltitudeAt(90, 100, Find)) < 1e-6);
	// Across the date line and the edges between elevation tiles.
	CHECK(std::abs(AltitudeAt(10, 180, Find) - AltitudeAt(10, -180, Find)) < 1e-6);
	CHECK(SheetsAt(10, 180).size() == 2);
}

static void TestService(const FSeas& Seas)
{
	std::atomic<int> Fetches = 0, Running = 0;
	FHelpers Helpers;
	Helpers.Work = [&](std::function<void()> Job) { ++Running; std::thread([&, Job = std::move(Job)] { Job(); --Running; }).detach(); };
	Helpers.Fetch = [&](const FPictureKey& Key, std::function<void(FPixels)> Done)
	{
		++Fetches;
		// The finest tiles are missing here.
		Helpers.Work([Key, Done] { Done(Key.Zoom > 8 ? FPixels() : Picture(Key, Hills)); });
	};
	Helpers.SeaLevel = [](double, double) { return 0.0; };
	const auto Service = std::make_shared<FTerrainService>(Helpers, Seas);
	double Known;
	CHECK(!Service->KnowsAltitude(46, 8, Known));
	std::promise<double> Altitude;
	Service->FindAltitude(46, 8, [&](double A) { Altitude.set_value(A); });
	CHECK(std::abs(Altitude.get_future().get() - Hills(46, 8)) < 5);
	CHECK(Service->KnowsAltitude(46, 8, Known) && std::abs(Known - Hills(46, 8)) < 5);
	const int Before = Fetches;
	std::vector<std::promise<std::size_t>> Sizes(8);
	for (auto& Size : Sizes) Service->MakeTile({ 11, 2130, 1550 }, [&Size](std::vector<std::uint8_t> Mesh) { Size.set_value(Mesh.size()); });
	for (auto& Size : Sizes) CHECK(Size.get_future().get() > 50000);
	CHECK(Fetches - Before < 20);
	Service->Stop();
	Service->MakeTile({ 11, 0, 0 }, [](std::vector<std::uint8_t>) { CHECK(!"called after Stop"); });
	while (Running) std::this_thread::sleep_for(std::chrono::milliseconds(5));
}

/** The internet comes back: coarse ground must not stay for good. */
static void TestReturn(const FSeas& Seas)
{
	std::atomic<bool> bOnline = false;
	FHelpers Helpers;
	Helpers.Work = [](std::function<void()> Job) { Job(); };
	Helpers.Fetch = [&](const FPictureKey& Key, std::function<void(FPixels)> Done) { Done(bOnline ? Picture(Key, Hills) : FPixels()); };
	Helpers.SeaLevel = [](double, double) { return 0.0; };
	Helpers.StandInTime = std::chrono::milliseconds(50);
	const auto Service = std::make_shared<FTerrainService>(Helpers, Seas);
	const auto Find = [&] { double Out = -1; Service->FindAltitude(46, 8, [&](double A) { Out = A; }); return Out; };
	CHECK(Find() == 0);
	bOnline = true;
	CHECK(Find() == 0);
	std::this_thread::sleep_for(std::chrono::milliseconds(80));
	CHECK(std::abs(Find() - Hills(46, 8)) < 5);
	Service->Stop();
}

static std::string Ask(int Port, const std::string& Text)
{
	const int Socket = socket(AF_INET, SOCK_STREAM, 0);
	sockaddr_in To{};
	To.sin_family = AF_INET; To.sin_addr.s_addr = htonl(INADDR_LOOPBACK); To.sin_port = htons(std::uint16_t(Port));
	if (connect(Socket, reinterpret_cast<sockaddr*>(&To), sizeof(To)) != 0) return {};
	for (const char C : Text) if (send(Socket, &C, 1, MSG_NOSIGNAL) != 1) break;
	std::string All; char Part[65536];
	for (ssize_t N; (N = recv(Socket, Part, sizeof(Part), 0)) > 0;) All.append(Part, std::size_t(N));
	close(Socket);
	return All;
}

static void TestServer()
{
	FReply Late;
	std::atomic<int> Asked = 0;
	{
		FLoopbackServer Server;
		CHECK(Server.Start([&](const std::string& Path, FReply Reply)
		{
			++Asked;
			if (Path == "/never") { Late = Reply; return; }
			if (Path == "/none") { Reply({}); return; }
			std::thread([Path, Reply] { std::this_thread::sleep_for(std::chrono::milliseconds(20)); Reply({ 200, "x/y", std::vector<std::uint8_t>(3000000, std::uint8_t(Path[1])) }); }).detach();
		}));
		CHECK(Server.GetPort() > 1023);
		const std::string One = Ask(Server.GetPort(), "GET /a?v=1 HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n");
		CHECK(One.rfind("HTTP/1.1 200 OK", 0) == 0 && One.size() > 3000000 && One.back() == 'a');
		const std::string Two = Ask(Server.GetPort(), "GET /a HTTP/1.1\r\n\r\nGET /b HTTP/1.1\r\nconnection: Close\r\n\r\n");
		CHECK(Two.size() > 6000000 && Two.back() == 'b');
		CHECK(Ask(Server.GetPort(), "GET /none HTTP/1.1\r\nConnection: close\r\n\r\n").rfind("HTTP/1.1 404", 0) == 0);
		CHECK(Ask(Server.GetPort(), "POST /a HTTP/1.1\r\n\r\n").empty());
		CHECK(Ask(Server.GetPort(), std::string(20000, 'x')).empty());
		std::vector<std::thread> Many;
		std::atomic<int> Good = 0;
		for (int I = 0; I < 40; ++I) Many.emplace_back([&] { if (Ask(Server.GetPort(), "GET /c HTTP/1.1\r\nConnection: close\r\n\r\n").size() > 3000000) ++Good; });
		for (auto& One_ : Many) One_.join();
		CHECK(Good == 40);
		std::thread Hanging([Port = Server.GetPort()] { Ask(Port, "GET /never HTTP/1.1\r\n\r\n"); });
		while (Asked < 45) std::this_thread::sleep_for(std::chrono::milliseconds(2));
		Hanging.detach();
		std::this_thread::sleep_for(std::chrono::milliseconds(20));
	}
	Late({ 200, "x/y", {} });
}

int main(int, char** Args)
{
	std::ifstream File(Args[1], std::ios::binary);
	const std::vector<std::uint8_t> Bytes((std::istreambuf_iterator<char>(File)), {});
	FSeas Seas;
	CHECK(Seas.Load(Bytes.data(), Bytes.size()));
	FSeas Broken;
	CHECK(!Broken.Load(Bytes.data(), Bytes.size() - 1));
	TestSeas(Seas);
	TestMesh(Seas);
	TestService(Seas);
	TestReturn(Seas);
	TestServer();
	std::printf(Failures ? "%d failed\n" : "All terrain tests passed\n", Failures);
	return Failures != 0;
}
