#include "ZoomiesHintCoach.h"
#include "ZoomiesPlanetView.h"
#include <cstdio>

static int Failed = 0, Checks = 0;
#define CHECK(X) do { ++Checks; if (!(X)) { ++Failed; std::printf("line %d: %s\n", __LINE__, #X); } } while (0)
static bool Near(double A, double B, double By = 1e-6) { return std::abs(A - B) < By; }
using H = EZoomiesHint;

static H Run(FZoomiesHintCoach& C, const FZoomiesHintMoment& M, double Seconds, H Until = H::Count)
{
	H Last = H::None;
	for (double T = 0; T < Seconds; T += 0.05) { Last = C.Tick(0.05, M); if (Last == Until) break; }
	return Last;
}

static void Planet()
{
	double X, Y;
	FZoomiesPlanetView V{ 40, -100, 7, 1, 0.5, 0.1 };
	CHECK(V.Project(40, -100, X, Y) && Near(X, 0.5) && Near(Y, 0.1));
	CHECK(V.Project(40, -90, X, Y) && X > 0.5);
	CHECK(V.Project(50, -100, X, Y) && Y > 0.1);
	CHECK(!V.Project(-40, 80, X, Y));
	// The outline of the globe is where the view just touches it.
	const double Edge = std::acos(1.0 / 7.0) * 180 / 3.14159265358979;
	FZoomiesPlanetView E{ 0, 0, 7, 1, 0, 0 };
	E.Project(0, Edge, X, Y);
	CHECK(Near(X, 1.0, 1e-6));

	for (double Aspect : { 1.333, 1.6, 1.778, 2.4 })
	{
		FZoomiesPlanetMotion M;
		for (int I = 0; I < 200; ++I) M.Tick(0.016, Aspect);
		CHECK(M.Get().X + 0.2 < Aspect);
		// Across the date line it takes the short way.
		M.PointAt(-18, 178);
		double Most = 0;
		for (int I = 0; I < 400; ++I) { const double B = M.Get().Lon; M.Tick(0.016, Aspect); Most = std::max(Most, std::abs(M.Get().Lon - B)); }
		M.Get().Project(-18, 178, X, Y);
		CHECK(Near(X, M.Get().X, 0.02));
		CHECK(Most < 6.0);
		M.Dive(-18, 178);
		CHECK(!M.IsDiveDone());
		for (int I = 0; I < 120; ++I) M.Tick(0.016, Aspect);
		CHECK(M.IsDiveDone());
		const FZoomiesPlanetView& V2 = M.Get();
		CHECK(Near(V2.X, 0) && Near(V2.Y, 0) && Near(V2.Lat, -18));
		// Same size as a camera 9,000 km up that sees 80 degrees across.
		const double Half = std::asin(1.0 / FZoomiesPlanetMotion::ArrivalDistance);
		CHECK(Near(V2.Radius / Aspect, std::tan(Half) / FZoomiesPlanetMotion::ArrivalHalfWidth, 1e-9));
	}
}

static void Hints()
{
	{	// Nothing during the first fall.
		FZoomiesHintCoach C; FZoomiesHintMoment M; M.bInAir = true; M.Speed = 60; M.Altitude = 900;
		CHECK(Run(C, M, 60) == H::None);
	}
	{	// On foot: how to fly, until it is done.
		FZoomiesHintCoach C; FZoomiesHintMoment M; M.bInControl = M.bOnFoot = true;
		CHECK(Run(C, M, 10, H::TakeOff) == H::TakeOff);
		C.Used(H::TakeOff);
		CHECK(C.Tick(0.05, M) == H::None);
		CHECK(Run(C, M, 60, H::TakeOff) != H::TakeOff);
	}
	{	// In the air: faster first, then up and down; and a pause between.
		FZoomiesHintCoach C; FZoomiesHintMoment M; M.bInControl = M.bInAir = true; M.Speed = 30; M.Altitude = 200;
		CHECK(Run(C, M, 10, H::Faster) == H::Faster);
		C.Used(H::Faster);
		CHECK(Run(C, M, 4.8) == H::None);
		CHECK(Run(C, M, 20, H::UpDown) == H::UpDown);
		// The laser cuts in once there is something to burn.
		M.bLaserWantsHint = true;
		C.Used(H::UpDown);
		CHECK(Run(C, M, 6, H::Laser) == H::Laser);
		C.Used(H::Laser); M.bLaserOn = true; M.bLaserWantsHint = false;
		CHECK(Run(C, M, 1, H::LaserBurn) == H::LaserBurn);
		CHECK(Run(C, M, 4.2) != H::LaserBurn);
		CHECK(Run(C, M, 200, H::LaserBurn) != H::LaserBurn);
	}
	{	// No parachute worn, no word about it.
		FZoomiesHintCoach C; FZoomiesHintMoment M; M.bInControl = M.bInAir = true; M.Altitude = 500; M.Speed = 30;
		CHECK(Run(C, M, 400, H::Parachute) != H::Parachute);
		M.bWearsParachute = true;
		FZoomiesHintCoach D;
		CHECK(Run(D, M, 200, H::Parachute) == H::Parachute);
	}
	{	// Ignored hints give up, except that nothing shows more than three times.
		FZoomiesHintCoach C; FZoomiesHintMoment M; M.bInControl = M.bOnFoot = true;
		int Times = 0; H Before = H::None;
		for (int I = 0; I < 20000; ++I) { const H N = C.Tick(0.05, M); if (N == H::TakeOff && Before != N) ++Times; Before = N; }
		CHECK(Times == 3);
	}
	{	// What was learned is kept.
		FZoomiesHintCoach C; C.Used(H::Laser); C.Used(H::Help);
		FZoomiesHintCoach D; D.SetLearned(C.GetLearned());
		CHECK(D.Knows(H::Laser) && D.Knows(H::Help) && !D.Knows(H::Stop));
	}
}

int main()
{
	Planet();
	Hints();
	std::printf("%d checks, %d failed\n", Checks, Failed);
	return Failed ? 1 : 0;
}
