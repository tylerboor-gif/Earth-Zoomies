// Flies many trips and checks that he never jumps, never digs into the ground, and ends just where the fall begins.
#include <algorithm>
#include <cstdio>
#include <cstdlib>
#include <string>

#include "TripPath.h"

using namespace Zoomies;

static int Wrong = 0;
static void Check(bool bGood, const std::string& What)
{
	if (bGood) return;
	++Wrong;
	std::printf("WRONG: %s\n", What.c_str());
}
static double Apart(const FVec3& A, const FVec3& B) { return std::sqrt((A.X - B.X) * (A.X - B.X) + (A.Y - B.Y) * (A.Y - B.Y) + (A.Z - B.Z) * (A.Z - B.Z)); }

static void Fly(const std::string& Name, FTripPath Path, const FVec3* Speed, FGeo Start, double Lon, double Lat, double Ready, double Ground, bool bShow, double Clear = 1e9)
{
	const double Dt = 1.0 / 60.0;
	FGeo Was = Path.Get().At;
	if (Speed)
	{
		Check(Apart(GeoToEcef(Was), GeoToEcef(Start)) < 0.01, Name + " doesn't begin where he is");
		const double First = Apart(GeoToEcef(Path.GetNext(0.001).At), GeoToEcef(Was)) / 0.001;
		const double Had = std::sqrt(Speed->X * Speed->X + Speed->Y * Speed->Y + Speed->Z * Speed->Z);
		Check(std::fabs(First - Had) < 0.03 * Had + 2.0, Name + " begins at " + std::to_string(First) + " m/s instead of " + std::to_string(Had));
	}
	double Lowest = 1e9, Before = -1, Progress = 0, LeastMoving = 1e9;
	bool bLanded = false;
	int Steps = 0;
	while (!Path.IsOver() && Steps++ < 60 * 200)
	{
		if (!bLanded && Path.GetClock() >= Ready && Path.IsThere()) { Path.Land(Ground); bLanded = true; }
		Path.Step(Dt);
		const FTripPath::FPoint P = Path.Get();
		Lowest = std::min(Lowest, P.Above);
		const double Moved = Apart(GeoToEcef(P.At), GeoToEcef(Was)) / Dt;
		// What the eye sees is speed for the height. That may change, but never at once.
		const double Seen = Moved / (P.Above + 60.0);
		if (Before >= 0) Check(std::fabs(Seen - Before) < 0.35, Name + " jerks at " + std::to_string(Path.GetClock()) + " s: " + std::to_string(Before) + " to " + std::to_string(Seen));
		if (Path.GetClock() > 1.0 && !Path.IsOver()) LeastMoving = std::min(LeastMoving, Seen);
		Check(Path.GetProgress() >= Progress - 1e-9 && Path.GetProgress() <= 1.0, Name + ": the line goes back");
		Progress = Path.GetProgress();
		Before = Seen;
		Was = P.At;
		if (bShow && Steps % 30 == 0) std::printf("   %5.1f s  %8.1f km up  %8.2f km/s  %6.2f %7.2f  line %.2f\n", Path.GetClock(), P.Above / 1000, Moved / 1000, P.At.Lat, P.At.Lon, Progress);
	}
	const FTripPath::FPoint End = Path.Get();
	Check(Path.IsOver(), Name + " never ends");
	Check(std::fabs(End.Above - FTripPath::FallHeight) < 4 && std::fabs(End.At.Height - Ground - End.Above) < 0.01, Name + " ends " + std::to_string(End.Above) + " m up");
	Check(Apart(GeoToEcef(End.At), GeoToEcef({ Lon, Lat, End.At.Height })) < 1, Name + " ends beside the place");
	const FTripPath::FPoint Next = Path.GetNext(0.01);
	Check(std::fabs((End.Above - Next.Above) / 0.01 - FTripPath::FallSpeed) < 3, Name + " ends at the wrong speed");
	Check(Lowest > std::min(FTripPath::FallHeight - 5, 0.5 * Clear) - 1, Name + " comes down to " + std::to_string(Lowest) + " m");
	std::printf("%-28s %5.1f s, ready after %4.1f, moves at least %.3f of his height a second\n", Name.c_str(), Path.GetClock(), Ready, LeastMoving);
}

int main(int Count, char**)
{
	const bool bShow = Count > 1;
	const struct { const char* Name; FGeo At; double Ground; FVec3 Speed; double Lon, Lat; } Trips[] = {
		{ "next town", { -84.5, 38.0, 310 }, 300, { 40, 10, 0 }, -84.3, 38.1 },
		{ "coast to coast", { -73.98, 40.75, 412 }, 12, { 100, -50, 20 }, -122.4, 37.8 },
		{ "other side of the world", { 0.0, 51.0, 60 }, 50, { 0, 0, 0 }, 180.0, -51.0 },
		{ "over the date line", { 139.7, 35.7, 2000 }, 40, { 0, 300, -100 }, -157.8, 21.3 },
		{ "to the pole", { 10.0, 60.0, 500 }, 100, { 0, 0, 0 }, 0.0, 90.0 },
		{ "same place", { 2.3, 48.85, 90 }, 80, { 5, 5, -30 }, 2.3, 48.85 },
		{ "falling fast and low", { 2.3, 48.85, 130 }, 80, { 0, 0, -120 }, 12.5, 41.9 },
		{ "very fast", { 2.3, 48.85, 9000 }, 80, { 3000, 0, 0 }, 12.5, 41.9 },
		{ "from another trip", { 2.3, 48.85, 4000000 }, 80, { 20000, 0, 0 }, 3.5, 47.9 },
	};
	for (const auto& T : Trips)
	{
		for (const double Ready : { 0.0, 9.0, 45.0 })
		{
			FTripPath Path;
			Path.FromFlight(T.At, T.Ground, T.Speed, T.Lon, T.Lat);
			Fly(T.Name, Path, &T.Speed, T.At, T.Lon, T.Lat, Ready, 250.0, bShow && Ready == 9.0, T.At.Height - T.Ground);
		}
	}
	for (const double Ready : { 0.0, 9.0, 45.0 })
	{
		FTripPath Path;
		Path.FromSpace(-95.0, 40.0);
		Fly("from the welcome screen", Path, nullptr, {}, -95.0, 40.0, Ready, 1600.0, bShow);
	}
	if (Wrong) { std::printf("%d things are wrong\n", Wrong); return 1; }
	std::printf("All trips are good\n");
}
