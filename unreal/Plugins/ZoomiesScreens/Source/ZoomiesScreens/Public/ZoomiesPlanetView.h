#pragma once

// Plain C++, also compiled by Tests/run.sh. The material in Art/globe.hlsl does the same sums.

#include <algorithm>
#include <cmath>

/** How the welcome screen looks at its globe. Lengths on the picture are in half picture heights, from the middle, right and up. */
struct FZoomiesPlanetView
{
	/** The spot that faces us. North is up. */
	double Lat = 0.0;
	double Lon = 0.0;
	/** From the Earth's centre, in Earth radii. */
	double Distance = 6.0;
	/** Of the globe's outline. */
	double Radius = 1.0;
	double X = 0.0;
	double Y = 0.0;

	/** False when the place is on the far side. */
	bool Project(double PlaceLat, double PlaceLon, double& OutX, double& OutY) const
	{
		constexpr double ToRadians = 3.14159265358979323846 / 180.0;
		const double A = PlaceLat * ToRadians, B = Lat * ToRadians, Turn = (PlaceLon - Lon) * ToRadians;
		const double Right = std::cos(A) * std::sin(Turn);
		const double Up = std::sin(A) * std::cos(B) - std::cos(A) * std::sin(B) * std::cos(Turn);
		const double Near = std::sin(A) * std::sin(B) + std::cos(A) * std::cos(B) * std::cos(Turn);
		const double Focal = Radius * std::sqrt(Distance * Distance - 1.0);
		OutX = X + Focal * Right / (Distance - Near);
		OutY = Y + Focal * Up / (Distance - Near);
		return Near > 1.0 / Distance;
	}
};

/** Moves the globe: a slow turn at rest, over to a place somebody points at, and down to the place they pick. */
class FZoomiesPlanetMotion
{
public:
	/** What the real Earth's camera shows when the trip begins, so that one can melt into the other. */
	static constexpr double ArrivalDistance = (6371.0 + 9000.0) / 6371.0;
	static constexpr double ArrivalHalfWidth = 0.83909963117728; // tan(80 / 2 degrees)
	static constexpr double DiveSeconds = 1.15;

	void PointAt(double Lat, double Lon) { bPointing = true; ToLat = Lat; ToLon = Lon; }
	void PointAway() { bPointing = false; }

	void Dive(double Lat, double Lon)
	{
		bDiving = true;
		DiveTime = 0.0;
		From = View;
		ToLat = Lat;
		ToLon = Lon;
	}

	bool IsDiving() const { return bDiving; }
	bool IsDiveDone() const { return bDiving && DiveTime >= DiveSeconds; }
	const FZoomiesPlanetView& Get() const { return View; }

	/** Aspect is the picture's width through its height. */
	void Tick(double Seconds, double Aspect)
	{
		Seconds = std::clamp(Seconds, 0.0, 0.1);
		if (bDiving)
		{
			DiveTime = std::min(DiveTime + Seconds, DiveSeconds);
			const double T = DiveTime / DiveSeconds;
			const double Turn = Smooth(std::min(1.0, T * 1.25));
			const double Fall = T * T * (3.0 - 2.0 * T);
			View.Lat = Mix(From.Lat, ToLat, Turn);
			View.Lon = From.Lon + Shortest(ToLon - From.Lon) * Turn;
			View.X = From.X * (1.0 - Turn);
			View.Y = From.Y * (1.0 - Turn);
			View.Distance = Mix(From.Distance, ArrivalDistance, Fall);
			View.Radius = Mix(From.Radius, ArrivalRadius(Aspect), Fall);
			return;
		}
		Time += Seconds;
		View.Distance = 7.0;
		View.Radius = 1.0;
		// The right part of the picture, a little cut off by its edge, clear of the words on the left.
		View.X = std::max(0.42 * Aspect, 1.98 - Aspect);
		View.Y = 0.0;
		const double RestLat = 24.0;
		const double RestLon = -92.0 + 7.0 * std::sin(Time * 0.05);
		const double WantLat = bPointing ? std::clamp(ToLat, -50.0, 50.0) : RestLat;
		const double WantLon = bPointing ? ToLon : RestLon;
		// A turn with a soft start and a soft end, whatever it is asked for on the way.
		Spring(View.Lat, SpeedLat, WantLat - View.Lat, Seconds);
		Spring(View.Lon, SpeedLon, Shortest(WantLon - View.Lon), Seconds);
	}

	static double ArrivalRadius(double Aspect)
	{
		return Aspect / ArrivalHalfWidth / std::sqrt(ArrivalDistance * ArrivalDistance - 1.0);
	}

private:
	static double Mix(double A, double B, double T) { return A + (B - A) * T; }
	static double Smooth(double T) { return T * T * T * (T * (T * 6.0 - 15.0) + 10.0); }
	static double Shortest(double Degrees) { return Degrees - 360.0 * std::round(Degrees / 360.0); }
	static void Spring(double& Value, double& Speed, double Left, double Seconds)
	{
		constexpr double Rate = 3.2;
		for (int Step = 0; Step < 4; ++Step)
		{
			const double Dt = Seconds / 4.0;
			Speed += (Rate * Rate * Left - 2.0 * Rate * Speed) * Dt;
			Value += Speed * Dt;
			Left -= Speed * Dt;
		}
	}

	FZoomiesPlanetView View{ 24.0, -92.0, 7.0, 1.0, 0.67, 0.0 };
	FZoomiesPlanetView From;
	double SpeedLat = 0.0;
	double SpeedLon = 0.0;
	double ToLat = 0.0;
	double ToLon = 0.0;
	double Time = 0.0;
	double DiveTime = 0.0;
	bool bPointing = false;
	bool bDiving = false;
};
