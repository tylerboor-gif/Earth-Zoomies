// Tests the pictures on the ground: with made-up photos, and, given a folder and places, with real ones. See photos.sh.
#include <atomic>
#include <chrono>
#include <condition_variable>
#include <cstdio>
#include <cstdlib>
#include <deque>
#include <filesystem>
#include <fstream>
#include <iterator>
#include <set>
#include <thread>
#include <tuple>

#include "Photos.h"

#ifdef REAL
#define STB_IMAGE_IMPLEMENTATION
#define STB_IMAGE_STATIC
#include <stb_image.h>
#endif

using namespace ZoomiesTerrain;

static int Failures = 0;
static void Check(bool bGood, const char* What) { if (!bGood) { ++Failures; std::printf("WRONG: %s\n", What); } }

static FPixels Plain(int R, int G, int B)
{
	FPixels Out;
	Out.Bytes.resize(Edge * Edge * 4);
	for (int I = 0; I < Edge * Edge; ++I) { Out.Bytes[I * 4] = std::uint8_t(R); Out.Bytes[I * 4 + 1] = std::uint8_t(G); Out.Bytes[I * 4 + 2] = std::uint8_t(B); Out.Bytes[I * 4 + 3] = 255; }
	return Out;
}

[[maybe_unused]] static FPixels Clear() { FPixels Out; Out.Bytes.assign(Edge * Edge * 4, 0); return Out; }

static void Varint(std::vector<std::uint8_t>& Out, std::uint64_t N) { while (N > 127) { Out.push_back(std::uint8_t(N | 128)); N >>= 7; } Out.push_back(std::uint8_t(N)); }
static void Part(std::vector<std::uint8_t>& Out, int Id, const std::vector<std::uint8_t>& In) { Varint(Out, std::uint64_t(Id << 3 | 2)); Varint(Out, In.size()); Out.insert(Out.end(), In.begin(), In.end()); }
static std::vector<std::uint8_t> Text(const char* From) { return { From, From + std::strlen(From) }; }

/** A street map tile whose western half is water of a kind. */
static std::vector<std::uint8_t> HalfWet(const char* Kind)
{
	std::vector<std::uint8_t> Shape, Feature, Value, Layer, File;
	for (const int N : { 9, 0, 0, 26, 4096, 0, 0, 8192, 4095, 0, 15 }) Varint(Shape, std::uint64_t(N));
	Part(Feature, 2, { 0, 0 }); Feature.push_back(3 << 3); Feature.push_back(3); Part(Feature, 4, Shape);
	Part(Value, 1, Text(Kind));
	Part(Layer, 1, Text("water")); Part(Layer, 2, Feature); Part(Layer, 3, Text("class")); Part(Layer, 4, Value);
	Layer.push_back(5 << 3); Varint(Layer, 4096);
	Part(File, 3, Layer);
	return File;
}

struct FAnswerFile
{
	std::vector<std::uint8_t> File;
	const std::uint8_t* At(int X, int Y) const { return File.data() + 18 + (Y * Edge + X) * 4; }
};
static FAnswerFile Ask(FPhotoService& Service, const FTile& Tile)
{
	FAnswerFile Out;
	std::atomic<bool> bDone = false;
	Service.MakePhoto(Tile, [&](std::vector<std::uint8_t> File) { Out.File = std::move(File); bDone = true; });
	for (int I = 0; !bDone && I < 6000; ++I) std::this_thread::sleep_for(std::chrono::milliseconds(5));
	Check(bDone, "every question is answered");
	return Out;
}

static FTile TileAt(double Lat, double Lon, int Level) { const double Size = 180.0 / (1 << Level); return { Level, int((Lon + 180) / Size), int((Lat + 90) / Size) }; }

static void TestMadeUp()
{
	int Air = 0, World = 0, Map = 0;
	std::set<EPhotoSource> Asked;
	bool bAirBlack = false, bAllFail = false;
	FPhotoHelpers Helpers;
	Helpers.Work = [](std::function<void()> Do) { Do(); };
	Helpers.Fetch = [&](const FPhotoKey& Key, std::function<void(FPixels)> Done)
	{
		++(Key.Source == EPhotoSource::America ? Air : World);
		Asked.insert(Key.Source);
		if (bAllFail) { Done({}); return; }
		Done(Key.Source == EPhotoSource::World ? Plain(60, 90, 50) : bAirBlack ? Plain(1, 0, 2) : Plain(150, 150, 150));
	};
	Helpers.FetchStreets = [&](const FPhotoKey&, std::function<void(bool, std::vector<std::uint8_t>)> Done) { ++Map; if (bAllFail) Done(false, {}); else Done(true, HalfWet("ocean")); };
	const auto Service = std::make_shared<FPhotoService>(Helpers, FSeas());

	const FAnswerFile Far = Ask(*Service, TileAt(50, 10, 10));
	Check(Far.File.size() == 18 + Edge * Edge * 4 && World == 1 && Air == 0, "abroad only the photo from space is asked for");
	int Wet = 0, Dry = 0;
	for (int I = 0; I < Edge; ++I) { const int A = Far.At(I, 100)[3]; Wet += A == 255; Dry += A == 0; }
	Check(Wet + Dry >= Edge - 4 && (Wet == Edge || Dry == Edge || (Wet > 0 && Dry > 0)), "water is water or land, but for the shore");

	// Abroad each survey is asked only within its borders, from the level on where its photos are from the air.
	const auto Abroad = std::make_shared<FPhotoService>(Helpers, FSeas());
	for (const auto& [Lat, Lon, Source, First] : { std::tuple{ 48.85, 2.35, EPhotoSource::France, 12 }, { 46.95, 7.45, EPhotoSource::Switzerland, 12 }, { 40.42, -3.70, EPhotoSource::Spain, 13 }, { 35.66, 139.70, EPhotoSource::Japan, 13 }, { 52.37, 4.90, EPhotoSource::World, 99 }, { 38.72, -9.14, EPhotoSource::World, 99 }, { 41.90, 12.48, EPhotoSource::World, 99 }, { 37.57, 126.98, EPhotoSource::World, 99 } })
	{
		for (int Level = 11; Level <= 15; ++Level)
		{
			Asked.clear();
			Ask(*Abroad, TileAt(Lat, Lon, Level));
			std::set<EPhotoSource> Want{ Level < First ? EPhotoSource::World : Source };
			if (Level >= First) Want.insert(EPhotoSource::World);
			for (const EPhotoSource One : Asked) Check(Want.count(One), "the right survey is asked");
			Check(Level < First || Level == 14 || Asked.count(Source), "and it is asked");
		}
	}
	Abroad->Stop();
	// What it leaves white comes from space, but snow is snow.
	Helpers.Fetch = [&](const FPhotoKey& Key, std::function<void(FPixels)> Done)
	{
		FPixels Out = Plain(60, 90, 50);
		if (Key.Source == EPhotoSource::France) for (int I = 0; I < Edge * Edge; ++I) for (int C = 0; C < 3; ++C) Out.Bytes[I * 4 + C] = I % Edge < 100 ? 255 : I % 7 ? 255 : 200;
		Done(Out);
	};
	const auto Snowy = std::make_shared<FPhotoService>(Helpers, FSeas());
	const FAnswerFile Snow = Ask(*Snowy, TileAt(45.5, 3.14, 12));
	int White = 0, Green = 0;
	for (int I = 0; I < Edge * Edge; ++I) if (const std::uint8_t* P = Snow.At(I % Edge, I / Edge); P[3] == 0) { White += P[0] > 150; Green += P[1] > P[0] + 8 && P[0] < 150; }
	Check(White + Green > 0 && Green > 0, "white that means nothing is filled from space");
	Snowy->Stop();

	const int WorldNear = World;
	const FAnswerFile Near = Ask(*Service, TileAt(40, -100, 14));
	Check(Air > 0 && World <= WorldNear + 9, "over America the air photo is asked for");
	bAirBlack = true;
	const int WorldBefore = World;
	const FAnswerFile Edge1 = Ask(*Service, TileAt(43.7, -79.4, 13));
	Check(World > WorldBefore, "where the air photo is black, the one from space stands in");
	for (int I = 0; I < Edge; ++I) if (Edge1.At(I, 5)[3] == 0) Check(Edge1.At(I, 5)[1] > 40, "no black land across the border");
	const int Before = World + Air + Map;
	Ask(*Service, TileAt(50, 10, 10));
	Check(World + Air + Map == Before, "what is here isn't asked for again");
	bAllFail = true;
	Check(Ask(*Service, TileAt(10, 10, 9)).File.empty(), "nothing at all gives nothing");
	bAllFail = false;
	Check(!Ask(*Service, TileAt(10, 10, 9)).File.empty(), "and works the next time");
	for (int Level = 0; Level < 3; ++Level) for (int Y = 0; Y < 1 << Level; ++Y) for (int X = 0; X < 2 << Level; ++X) Check(!Ask(*Service, { Level, X, Y }).File.empty(), "the whole Earth has pictures");
	const FTones Tones = MatchTones([](double U, double, float (&Have)[3], float (&Want)[3]) { for (int C = 0; C < 3; ++C) { Have[C] = 0.2f; Want[C] = 0.1f; } return U > 0.5; });
	Check(std::abs(Tones.By[0][1] - 0.5f) < 0.02f && std::abs(Tones.By[63][1] - 0.5f) < 0.02f, "tones reach where nothing could be compared");
	const FTones Hazy = MatchTones([](double U, double, float (&Have)[3], float (&Want)[3]) { const float Light = 0.05f + 0.1f * (int(U * 96) % 2); for (int C = 0; C < 3; ++C) { Want[C] = Light; Have[C] = Light * 0.5f + 0.1f; } return true; }, true);
	Check(std::abs(0.175f * Hazy.By[9][1] + Hazy.Add[9][1] - 0.15f) < 0.01f && std::abs(0.125f * Hazy.By[9][1] + Hazy.Add[9][1] - 0.05f) < 0.01f, "a hazy patch of a patchwork gets clear");
	bAirBlack = false;
	FPixels Own = Plain(150, 150, 150);
	bool bDone = false;
	Service->Recolour({ 3643, 6200, Edge, 4, Own.Bytes.data() }, [&] { bDone = true; });
	const FAnswerFile Around = Ask(*Service, TileAt(40, -99.94, 13));
	Check(bDone && Own.Bytes[0] != 150, "the homes' photos get other colours");
	int Dry1 = 0;
	while (Dry1 < Edge - 4 && Around.At(Dry1, 128)[3]) ++Dry1;
	Check(std::abs(Own.Bytes[1] - Around.At(Dry1 + 3, 128)[1]) < 12, "and those of the ground around");
	Service->Stop();

	float Grass[3] = { 0.097f, 0.14f, 0.075f }, Space[3] = { 0.002f, 0.022f, 0.003f };
	ClearAirPhoto(Grass); ClearSpacePhoto(Space);
	Check(std::abs(Grass[1] - Space[1]) < 0.05f, "a forest is nearly the same in both photos");
}

#ifdef REAL
class FPool
{
public:
	explicit FPool(int Count) { for (int I = 0; I < Count; ++I) std::thread([this] { for (;;) { std::function<void()> Job; { std::unique_lock Hold(Lock); Bell.wait(Hold, [this] { return !Jobs.empty(); }); Job = std::move(Jobs.front()); Jobs.pop_front(); } Job(); } }).detach(); }
	void Add(std::function<void()> Job) { { std::lock_guard Hold(Lock); Jobs.push_back(std::move(Job)); } Bell.notify_one(); }
private:
	std::mutex Lock; std::condition_variable Bell; std::deque<std::function<void()>> Jobs;
};

static std::vector<std::uint8_t> Download(const std::string& Folder, const std::string& Name, const std::string& Url)
{
	const std::string Path = Folder + "/" + Name;
	if (!std::filesystem::exists(Path)) (void)!std::system(("curl -fsS --compressed --retry 2 -m 30 -o " + Path + ".part '" + Url + "' && mv " + Path + ".part " + Path).c_str());
	std::ifstream File(Path, std::ios::binary);
	return { (std::istreambuf_iterator<char>(File)), {} };
}

static FPixels Unpack(const std::vector<std::uint8_t>& File)
{
	FPixels Out;
	if (File.size() < 100) return Out;
	int Wide = 0, High = 0, Kinds = 0;
	stbi_uc* Data = stbi_load_from_memory(File.data(), int(File.size()), &Wide, &High, &Kinds, 4);
	if (Data) Out.Bytes.assign(Data, Data + Wide * High * 4);
	stbi_image_free(Data);
	return Out;
}

static void DrawReal(int Count, char** Args)
{
	const std::string Folder = Args[1], Streets = Args[2];
	const auto Net = std::make_shared<FPool>(16), Work = std::make_shared<FPool>(4);
	std::atomic<long> Micros = 0;
	std::atomic<int> Asked = 0;
	FPhotoHelpers Helpers;
	Helpers.Work = [&](std::function<void()> Do) { Work->Add([&, Do] { const auto Start = std::chrono::steady_clock::now(); Do(); Micros += long(std::chrono::duration_cast<std::chrono::microseconds>(std::chrono::steady_clock::now() - Start).count()); }); };
	const auto Id = [](const FPhotoKey& K) { return std::to_string(int(K.Source)) + "-" + std::to_string(K.Zoom) + "-" + std::to_string(K.X) + "-" + std::to_string(K.Y); };
	Helpers.Fetch = [&](const FPhotoKey& K, std::function<void(FPixels)> Done)
	{
		++Asked;
		Net->Add([=]
		{
			const FPhotoPlace Place = PlaceOf(K);
			const auto File = Download(Folder, Place.Name, Place.Address);
			// The game knows a missing one by its answer.
			Done(File.empty() && K.Source != EPhotoSource::World ? Clear() : Unpack(File));
		});
	};
	Helpers.FetchStreets = [&](const FPhotoKey& K, std::function<void(bool, std::vector<std::uint8_t>)> Done)
	{
		++Asked;
		Net->Add([=] { auto File = Download(Folder, Id(K) + ".pbf", Streets + "/" + std::to_string(K.Zoom) + "/" + std::to_string(K.X) + "/" + std::to_string(K.Y) + ".pbf"); const bool bCame = !File.empty(); Done(bCame, std::move(File)); });
	};
	FSeas Seas;
	std::ifstream Map("Content/Data/seas.bin", std::ios::binary);
	const std::vector<std::uint8_t> Bytes{ (std::istreambuf_iterator<char>(Map)), {} };
	Check(Seas.Load(Bytes.data(), Bytes.size()), "the map of the seas");
	const auto Service = std::make_shared<FPhotoService>(Helpers, Seas);
	for (int A = 3; A < Count; ++A)
	{
		char Name[64]; double Lat, Lon; int Level, Wide;
		if (std::sscanf(Args[A], "%63[^=]=%lf,%lf,%d,%d", Name, &Lat, &Lon, &Level, &Wide) != 5) continue;
		const FTile Middle = TileAt(Lat, Lon, Level);
		std::vector<std::uint8_t> Picture(std::size_t(Wide) * Wide * Edge * Edge * 3);
		const int AskedBefore = Asked; const long MicrosBefore = Micros;
		const auto Start = std::chrono::steady_clock::now();
		std::atomic<int> Missing = Wide * Wide;
		for (int J = 0; J < Wide; ++J) for (int I = 0; I < Wide; ++I)
		{
			const FTile Tile{ Level, Middle.X - Wide / 2 + I, Middle.Y + Wide / 2 - J };
			Service->MakePhoto(Tile, [&, I, J](std::vector<std::uint8_t> File)
			{
				if (!File.empty()) for (int Y = 0; Y < Edge; ++Y) for (int X = 0; X < Edge; ++X) for (int C = 0; C < 3; ++C) Picture[((std::size_t(J) * Edge + Y) * Wide * Edge + I * Edge + X) * 3 + C] = File[18 + (Y * Edge + X) * 4 + 2 - C];
				--Missing;
			});
		}
		while (Missing) std::this_thread::sleep_for(std::chrono::milliseconds(5));
		std::printf("%s: %d tiles, %d downloads, %.1f s, %.1f ms of work a tile\n", Name, Wide * Wide, Asked - AskedBefore, std::chrono::duration<double>(std::chrono::steady_clock::now() - Start).count(), double(Micros - MicrosBefore) / 1000 / (Wide * Wide));
		std::ofstream Out(Folder + "/" + Name + ".ppm", std::ios::binary);
		Out << "P6\n" << Wide * Edge << ' ' << Wide * Edge << "\n255\n";
		Out.write(reinterpret_cast<const char*>(Picture.data()), std::streamsize(Picture.size()));
	}
	Service->Stop();
	std::fflush(stdout);
	_Exit(Failures != 0);
}
#endif

int main(int Count, char** Args)
{
	TestMadeUp();
	std::printf(Failures ? "%d WRONG\n" : "All photo tests passed\n", Failures);
#ifdef REAL
	if (Count > 3) DrawReal(Count, Args);
#else
	(void)Count; (void)Args;
#endif
	return Failures != 0;
}
