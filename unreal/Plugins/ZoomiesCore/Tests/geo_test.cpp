// g++ -std=c++20 -Wall -Wextra -I ../Source/ZoomiesCore/Public geo_test.cpp -o /tmp/geo_test && /tmp/geo_test ../Content/Data/egm96-degree.bin
#include "ZoomiesGeo.h"

#include <cstdio>
#include <fstream>
#include <iterator>
#include <vector>

using namespace Zoomies;

static int Failures = 0;
static void Near(const char* What, double Got, double Want, double Slack)
{
	if (!(std::fabs(Got - Want) <= Slack))
	{
		++Failures;
		std::printf("FAIL %s: %.9f, expected %.9f\n", What, Got, Want);
	}
}

int main(int Count, char** Args)
{
	const FVec3 Equator = GeoToEcef({ 0, 0, 0 });
	Near("equator", Equator.X, 6378137.0, 1e-6);
	Near("pole", GeoToEcef({ 0, 90, 0 }).Z, 6356752.314245, 1e-5);

	for (double Lat : { -90.0, -63.0, -0.001, 0.0, 27.98, 51.5, 89.9999, 90.0 })
		for (double Lon : { -179.9, -73.9, 0.0, 12.0, 179.9 })
			for (double Height : { -400.0, 0.0, 8848.0, 400000.0, 20000000.0 })
			{
				const FGeo Back = EcefToGeo(GeoToEcef({ Lon, Lat, Height }));
				Near("lat", Back.Lat, Lat, 1e-10);
				Near("height", Back.Height, Height, 1e-4);
				if (std::fabs(Lat) < 89.0) Near("lon", Back.Lon, Lon, 1e-10);
			}

	const FFrame Frame({ -73.9857, 40.7484, 0 });
	const FVec3 North = Frame.GeoToWorld({ -73.9857, 40.7584, 0 });
	Near("north is -Y", North.Y, -111050, 100);
	Near("north has no X", North.X, 0, 1e-3);
	const FVec3 EastPoint = Frame.GeoToWorld({ -73.9757, 40.7484, 100 });
	Near("east is +X", EastPoint.X, 84450, 100);
	Near("up is +Z", Frame.GeoToWorld({ -73.9857, 40.7484, 10 }).Z, 1000, 1e-3);
	const FVec3 Up = Frame.UpAt({ 0, 0, 0 });
	Near("up at the origin", Up.Z, 1, 1e-12);

	// One place on Earth stays put when the origin moves.
	const FFrame Next({ -73.2, 41.1, 0 });
	const FVec3 Same = Next.EcefToWorld(Frame.WorldToEcef(EastPoint));
	const FVec3 Direct = Next.GeoToWorld({ -73.9757, 40.7484, 100 });
	Near("moved origin x", Same.X, Direct.X, 1e-3);
	Near("moved origin y", Same.Y, Direct.Y, 1e-3);
	Near("moved origin z", Same.Z, Direct.Z, 1e-3);

	if (Count > 1)
	{
		std::ifstream File(Args[1], std::ios::binary);
		const std::vector<char> Bytes((std::istreambuf_iterator<char>(File)), {});
		Near("geoid size", double(Bytes.size()), double(GeoidBytes), 0);
		const auto* Table = reinterpret_cast<const std::uint8_t*>(Bytes.data());
		// Known EGM96 heights: the low south of India, the high near New Guinea, New York.
		Near("India", SeaLevel(Table, 5, 79), -105, 4);
		Near("New Guinea", SeaLevel(Table, -8, 147), 75, 10);
		Near("New York", SeaLevel(Table, 40.75, -73.99), -32.8, 1);
		Near("date line", SeaLevel(Table, 10, 180), SeaLevel(Table, 10, -180), 1e-9);
	}
	std::printf(Failures ? "%d failed\n" : "all passed\n", Failures);
	return Failures ? 1 : 0;
}
