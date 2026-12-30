// Checks where the water is. Without a folder: made-up tiles, offline. With one: real tiles, see water.sh.
#include <atomic>
#include <chrono>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <filesystem>
#include <fstream>
#include <iterator>
#include <random>
#include <string>

#include "TerrainService.h"
#include "Water.h"

using namespace ZoomiesTerrain;
using FBytes = std::vector<std::uint8_t>;

static int Failures = 0;
#define CHECK(What) do { if (!(What)) { std::printf("FAILED line %d: %s\n", __LINE__, #What); ++Failures; } } while (0)

static FBytes ReadFile(const std::string& Name)
{
	std::ifstream File(Name, std::ios::binary);
	return { std::istreambuf_iterator<char>(File), {} };
}

static void Number(FBytes& Out, std::uint64_t Value) { for (; Value > 127; Value >>= 7) Out.push_back(std::uint8_t(Value | 128)); Out.push_back(std::uint8_t(Value)); }
static void Part(FBytes& Out, int Field, const FBytes& Inner) { Number(Out, std::uint64_t(Field) << 3 | 2); Number(Out, Inner.size()); Out.insert(Out.end(), Inner.begin(), Inner.end()); }
static FBytes Text(const std::string& Words) { return { Words.begin(), Words.end() }; }

struct FBox { int X0, Y0, X1, Y1; const char* Class; bool bHole = false; bool bDry = false; };

/** A tile of boxes, 4096 wide, with a square hole in the middle of those that want one. */
static FBytes Boxes(const std::vector<FBox>& All)
{
	FBytes Layer;
	Part(Layer, 1, Text("water"));
	std::uint64_t Index = 0;
	for (const FBox& Box : All)
	{
		FBytes Shape, Tags, Feature;
		int X = 0, Y = 0;
		const auto Go = [&](int NewX, int NewY) { for (const int D : { NewX - X, NewY - Y }) Number(Shape, std::uint32_t(D << 1) ^ std::uint32_t(D >> 31)); X = NewX; Y = NewY; };
		const auto Ring = [&](int A, int B, int C, int D) { Number(Shape, 9); Go(A, B); Number(Shape, 3 << 3 | 2); Go(C, B); Go(C, D); Go(A, D); Number(Shape, 15); };
		Ring(Box.X0, Box.Y0, Box.X1, Box.Y1);
		if (Box.bHole) { const int Mx = (Box.X0 + Box.X1) / 2, My = (Box.Y0 + Box.Y1) / 2; Ring(Mx - 200, My + 200, Mx + 200, My - 200); }
		Number(Tags, 0); Number(Tags, Index * 2); Number(Tags, 1); Number(Tags, Index * 2 + 1);
		Part(Feature, 2, Tags); Number(Feature, 3 << 3); Number(Feature, 3); Part(Feature, 4, Shape);
		Part(Layer, 2, Feature);
		++Index;
	}
	Part(Layer, 3, Text("class")); Part(Layer, 3, Text("intermittent"));
	for (const FBox& Box : All)
	{
		FBytes Name, Dry;
		Part(Name, 1, Text(Box.Class)); Part(Layer, 4, Name);
		Number(Dry, 4 << 3); Number(Dry, Box.bDry); Part(Layer, 4, Dry);
	}
	Number(Layer, 5 << 3); Number(Layer, 4096);
	FBytes File;
	Part(File, 3, Layer);
	return File;
}

static void TestTile()
{
	// A river runs into a lake with an island. A dry pond lies beside them.
	const FBytes File = Boxes({ { -64, 1000, 2000, 1100, "river" }, { 2000, 500, 4160, 3000, "lake", true }, { 200, 3000, 600, 3400, "pond", false, true } });
	const FWaterTilePtr Tile = FWaterTile::Read(8192, File.data(), File.size());
	CHECK(Tile && Tile->NeedsLevels());
	if (!Tile) return;
	const double Unit = 40075016.69 / 16384 / 4096;
	const auto Shore = [&](double X, double Y) { return Tile->ShoreAt(X / 4096, Y / 4096) / Unit; };
	CHECK(Tile->KindAt(1000 / 4096., 1050 / 4096.) == EWaterKind::River && Tile->KindAt(2500 / 4096., 1000 / 4096.) == EWaterKind::Lake);
	CHECK(std::abs(Shore(2300, 1750) - 300) < 5);
	CHECK(std::abs(Shore(1000, 1050) - 50) < 5);
	CHECK(std::abs(Shore(1000, 800) + 200) < 5);
	CHECK(std::abs(Shore(3080, 1750) + 200) < 9);   // on the island
	CHECK(Shore(2002, 1050) > 40);                  // no shore between river and lake
	CHECK(Shore(4090, 1000) > 400);                 // nor where the tile ends
	CHECK(Shore(400, 3200) < 0);
	double Level;
	CHECK(!Tile->LevelAt(.6, .3, Level));

	// The ground falls to the east. The river follows, the lake doesn't. A bridge crosses the river.
	FSheet Ground(Edge * Edge);
	for (int I = 0; I < Edge * Edge; ++I) Ground[I] = 100.f - (I % Edge) * .1f + (I % Edge == 40 ? 12.f : 0.f);
	const FWaterTilePtr Full = Tile->WithLevels(Ground);
	CHECK(!Full->NeedsLevels());
	double West = 0, East = 0, Bridge = 0, Lake = 0, Other = 0;
	CHECK(Full->LevelAt(200 / 4096., 1050 / 4096., West) && Full->LevelAt(1800 / 4096., 1050 / 4096., East) && Full->LevelAt(648 / 4096., 1050 / 4096., Bridge));
	CHECK(std::abs(West - 98.7) < 1 && std::abs(East - 88.7) < 1 && std::abs(Bridge - 95.9) < 1.5);
	CHECK(Full->LevelAt(2300 / 4096., 2000 / 4096., Lake) && Full->LevelAt(3900 / 4096., 800 / 4096., Other) && Lake == Other);

	CHECK(FWaterTile::Read(5, nullptr, 0));
	// Broken files must do no harm.
	std::mt19937 Dice(7);
	for (int Round = 0; Round < 300; ++Round)
	{
		FBytes Bad = File;
		for (int I = 0; I < 1 + Round % 4; ++I) Bad[Dice() % Bad.size()] = std::uint8_t(Dice());
		if (Round % 3 == 0) Bad.resize(Dice() % Bad.size());
		FWaterTile::Read(8192, Bad.data(), Bad.size());
	}
}

static void TestService(const FSeas& Seas)
{
	std::atomic<bool> bOnline = false;
	std::atomic<int> Fetches = 0;
	FWaterHelpers Helpers;
	Helpers.Work = [](std::function<void()> Do) { Do(); };
	// Column 9000 is a lake up to 41 units before its end. The next one is dry.
	Helpers.Fetch = [&](int X, int, std::function<void(bool, FBytes)> Done) { ++Fetches; Done(bOnline, !bOnline ? FBytes() : X == 9000 ? Boxes({ { -64, -64, 4055, 4160, "lake" } }) : FBytes()); };
	Helpers.Ground = [](const FPictureKey&, std::function<void(FSheetPtr)> Done) { Done(std::make_shared<FSheet>(Edge * Edge, 77.f)); };
	Helpers.RetryTime = std::chrono::milliseconds(0);
	const auto Service = std::make_shared<FWaterService>(Helpers, Seas);
	const auto Lon = [](double Column) { return Column / 16384 * 360 - 180; };
	const double Lat = 47;
	CHECK(!Service->Find(Lat, Lon(9000.5)).bKnown);
	bOnline = true;
	Service->Find(Lat, Lon(9000.5));
	const FWaterAnswer Wet = Service->Find(Lat, Lon(9000.5));
	CHECK(Wet.bKnown && Wet.Kind == EWaterKind::Lake && Wet.bSurfaceKnown && std::abs(Wet.Altitude - 77) < .01);
	// From the dry tile, the shore is seen across the border.
	const FWaterAnswer Dry = Service->Find(Lat, Lon(9001.01));
	CHECK(Dry.bKnown && Dry.Kind == EWaterKind::Land && std::abs(Dry.Shore + 0.02 * 1668) < 3);
	const int Before = Fetches;
	for (int I = 0; I < 100; ++I) Service->Find(Lat, Lon(9000.5));
	CHECK(Fetches == Before);
	Service->LookAhead(Lat, Lon(9100.5), 2000);
	CHECK(Fetches > Before + 4 && Service->Find(Lat, Lon(9100.5)).bKnown);

	const auto Start = std::chrono::steady_clock::now();
	for (int I = 0; I < 20000; ++I) Service->Find(Lat, Lon(9000.5));
	std::printf("20 questions take %.3f ms\n", std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - Start).count() / 1000);

	bOnline = false;
	const FWaterAnswer Sea = Service->Find(0, -30);
	CHECK(Sea.bKnown && Sea.Kind == EWaterKind::Sea && Sea.bSurfaceKnown && Sea.Altitude == 0);
	CHECK(!Service->Find(43.69, 7.27).bKnown && !Service->Find(90, 0).bKnown);
	Service->Stop();
	Service->Find(Lat, Lon(500));
}

int main(int Count, char** Args)
{
	FSeas Seas;
	const FBytes Map = ReadFile("Content/Data/seas.bin");
	CHECK(Seas.Load(Map.data(), Map.size()));
	if (Count < 2)
	{
		TestTile();
		TestService(Seas);
		std::printf(Failures ? "%d failed\n" : "All water tests passed\n", Failures);
		return Failures != 0;
	}

	// Real tiles: <folder> then name=lat,lon. Expects <folder>/<x>-<y>.pbf and .rgb, the elevation picture as raw bytes.
	const std::string Folder = Args[1];
	FWaterHelpers Helpers;
	Helpers.Work = [](std::function<void()> Do) { Do(); };
	Helpers.Fetch = [&](int X, int Y, std::function<void(bool, FBytes)> Done)
	{
		const std::string Name = Folder + "/" + std::to_string(X) + "-" + std::to_string(Y) + ".pbf";
		Done(std::filesystem::exists(Name), ReadFile(Name));
	};
	Helpers.Ground = [&](const FPictureKey& Key, std::function<void(FSheetPtr)> Done)
	{
		const FBytes Raw = ReadFile(Folder + "/" + std::to_string(Key.X) + "-" + std::to_string(Key.Y) + ".rgb");
		Done(std::make_shared<FSheet>(Raw.size() == Edge * Edge * 3 ? ReadSheet(Key, Raw.data(), 3, Seas) : FSheet(Edge * Edge, NAN)));
	};
	const auto Service = std::make_shared<FWaterService>(Helpers, Seas);
	static const char* const Kinds[] = { "land", "sea", "lake", "river" };
	for (int I = 2; I < Count; ++I)
	{
		char Name[64]; double Lat, Lon;
		if (std::sscanf(Args[I], "%63[^=]=%lf,%lf", Name, &Lat, &Lon) != 3) return 2;
		const auto Start = std::chrono::steady_clock::now();
		Service->Find(Lat, Lon);
		const double Took = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - Start).count();
		const FWaterAnswer A = Service->Find(Lat, Lon);
		std::printf("%-22s %-7s %-6s shore %7.0f m, surface %8.2f m%s, %4.0f ms for 9 tiles\n", Name, A.bKnown ? "known" : "unknown", Kinds[int(A.Kind)], A.Shore, A.Altitude, A.bSurfaceKnown ? "" : " (unknown)", Took);
	}
}
