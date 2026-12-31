// The way through space from one place on Earth to another. Plain C++ without Unreal, so that it can be tested
// anywhere: see Tools/trip_test.sh.
#pragma once

#include "ZoomiesGeo.h"

/**
 * Up out of the air, round the globe, and down again. Between the last two he circles above the place, always sinking a
 * little, for as long as it takes to load, so that nothing ever stands still. The dive ends where the first fall begins.
 */
class FTripPath
{
public:
	/** How the first fall wants him: metres above the ground, and metres a second. */
	static constexpr double FallHeight = 2400.0;
	static constexpr double FallSpeed = 100.0;
	/** Metres above the ground, straight above the place, where a trip from the welcome screen begins. */
	static constexpr double SpaceHeight = 9000000.0;

	struct FPoint
	{
		Zoomies::FGeo At;
		/** Metres above the ground. Rough on the way, right at the end. */
		double Above = 0.0;
	};

	/** From a flight: where he is, how high the ground lies there (above the ellipsoid, like all heights), and his speed east, north and up. */
	void FromFlight(const Zoomies::FGeo& Start, double Ground, const Zoomies::FVec3& Speed, double ToLon, double ToLat);
	/** From the welcome screen. */
	void FromSpace(double ToLon, double ToLat);

	/** The place is ready, and its ground is this high. The dive begins at once, or when he gets there. Counts once. */
	void Land(double Ground);

	void Step(double Seconds);
	FPoint Get() const { return Where(Clock); }
	/** Degrees and metres to add to get to where he will be a moment later: his speed, times that moment. */
	FPoint GetNext(double Seconds) const { return Where(Clock + Seconds); }

	/** Seconds since the start. */
	double GetClock() const { return Clock; }
	/** He has arrived above the place, and may land. */
	bool IsThere() const { return Clock >= Turned; }
	bool IsDiving() const { return bDives && Clock >= DiveAt; }
	bool IsOver() const { return bDives && Clock >= DiveAt + DiveLength; }
	/** Seconds until the fall begins, or -1 if nobody knows yet. */
	double GetLeft() const { return bDives ? DiveAt + DiveLength - Clock : -1.0; }
	/** 0 to 1. Waiting takes him from about 0.45 towards 0.75. */
	double GetProgress() const;

private:
	FPoint Where(double Time) const;
	/** Metres above the ground, before the dive. */
	double Climb(double Time) const;
	/** 0 to 1: how far round the globe. */
	double Way(double Time) const;

	Zoomies::FVec3 From, To; // straight up at both ends, in the Earth's own axes
	Zoomies::FVec3 Rush; // his speed at the start, in the same axes and in radians a second; it wears off
	double RushUp = 0.0, Wear = 0.5;
	double Low = 0.0, High = 0.0;
	double GroundFrom = 0.0, GroundTo = 0.0;
	double Rise = 0.0; // seconds up
	double TurnFrom = 0.0, Turned = 0.0;
	double Clock = 0.0;
	double DiveAt = 0.0, DiveLength = 0.0;
	double DiveCurve[6] = {}; // of the logarithm of the height
	bool bDives = false;
};
