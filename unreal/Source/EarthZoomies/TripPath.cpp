#include "TripPath.h"

#include <algorithm>

using Zoomies::FGeo;
using Zoomies::FVec3;

namespace
{
	/** Metres that the logarithm of the height is taken from, so that he doesn't creep off the ground. */
	constexpr double Lift = 60.0;
	/** Where he circles after a long wait: above the air, and near enough to see where he will go. */
	constexpr double Lowest = 120000.0;
	constexpr double Sinking = 9.0; // seconds
	/** How far to the side of the place he circles, for each metre of height, and how fast. */
	constexpr double Aside = 0.35;
	constexpr double Circling = 0.09; // radians a second
	constexpr double Widest = 2500000.0; // metres up, from where the circle grows no more: he should keep the place in sight

	/** 0 to 1, without a jerk at either end. */
	double Ease(double X)
	{
		X = std::clamp(X, 0.0, 1.0);
		return X * X * X * (10.0 + X * (6.0 * X - 15.0));
	}

	double Dot(const FVec3& A, const FVec3& B) { return A.X * B.X + A.Y * B.Y + A.Z * B.Z; }
	FVec3 Add(const FVec3& A, const FVec3& B, double Times) { return { A.X + B.X * Times, A.Y + B.Y * Times, A.Z + B.Z * Times }; }
	FVec3 Scaled(const FVec3& A, double Times) { return { A.X * Times, A.Y * Times, A.Z * Times }; }
	FVec3 Unit(const FVec3& A) { return Scaled(A, 1.0 / std::sqrt(Dot(A, A))); }

	FVec3 UpOf(double Lon, double Lat)
	{
		Lon *= Zoomies::Radians;
		Lat *= Zoomies::Radians;
		return { std::cos(Lat) * std::cos(Lon), std::cos(Lat) * std::sin(Lon), std::sin(Lat) };
	}

	void Sides(const FVec3& Up, FVec3& East, FVec3& North)
	{
		const double Flat = std::hypot(Up.X, Up.Y);
		East = Flat > 1e-9 ? FVec3{ -Up.Y / Flat, Up.X / Flat, 0.0 } : FVec3{ 0.0, 1.0, 0.0 };
		North = { Up.Y * East.Z - Up.Z * East.Y, Up.Z * East.X - Up.X * East.Z, Up.X * East.Y - Up.Y * East.X };
	}
}

void FTripPath::FromFlight(const FGeo& Start, double Ground, const FVec3& Speed, double ToLon, double ToLat)
{
	*this = FTripPath();
	From = UpOf(Start.Lon, Start.Lat);
	To = UpOf(ToLon, ToLat);
	GroundFrom = Ground;
	Low = std::max(0.0, Start.Height - Ground);

	FVec3 East, North;
	Sides(From, East, North);
	Rush = Scaled(Add(Scaled(East, Speed.X), North, Speed.Y), 1.0 / (Zoomies::EquatorRadius + Start.Height));
	RushUp = Speed.Z;
	// Falling fast and low, he turns round in what is left below him.
	if (RushUp < 0.0) Wear = std::min(Wear, 0.4 * Low / -RushUp);

	const double Angle = std::acos(std::clamp(Dot(From, To), -1.0, 1.0));
	High = std::clamp(Angle * Zoomies::EquatorRadius * 0.6, 300000.0, 5000000.0);
	Rise = 4.0;
	TurnFrom = 2.4;
	Turned = Rise + 2.2 + 0.9 * Angle;
}

void FTripPath::FromSpace(double ToLon, double ToLat)
{
	*this = FTripPath();
	From = To = UpOf(ToLon, ToLat);
	Low = High = SpaceHeight;
	Turned = 1.0;
}

double FTripPath::Way(double Time) const
{
	return Turned > TurnFrom ? Ease((Time - TurnFrom) / (Turned - TurnFrom)) : 1.0;
}

double FTripPath::Climb(double Time) const
{
	// He begins to sink before the globe has quite stopped turning.
	const double Waited = std::max(0.0, Time - (Rise > 0.0 ? Turned - 1.5 : 0.0));
	const double Sunk = Waited - 1.5 * (1.0 - std::exp(-Waited / 1.5));
	const double Top = Lowest + (High - Lowest) * std::exp(-Sunk / Sinking);
	const double Up = Rise > 0.0 ? Ease(Time / Rise) : 1.0;
	return (Low + Lift) * std::pow((Top + Lift) / (Low + Lift), Up) - Lift + RushUp * Wear * (1.0 - std::exp(-Time / Wear));
}

FTripPath::FPoint FTripPath::Where(double Time) const
{
	FPoint Point;
	double Ground = GroundFrom * (1.0 - Way(Time)), Near = 1.0;
	Point.Above = Climb(Time);
	if (bDives && Time >= DiveAt)
	{
		const double Gone = Time - DiveAt;
		const double X = std::min(Gone, DiveLength);
		double Curve = 0.0;
		for (int I = 5; I >= 0; --I) Curve = Curve * X + DiveCurve[I];
		Point.Above = std::exp(Curve) - FallSpeed * (Gone - X);
		Near = 1.0 - Ease(Gone / DiveLength);
		// Nobody knew before how high the ground is here.
		Ground = GroundTo * (1.0 - Near);
	}

	// Along the great circle. For places at opposite ends of the Earth any way is as good as another.
	const double Cos = std::clamp(Dot(From, To), -1.0, 1.0), Angle = std::acos(Cos);
	FVec3 Up = To;
	if (Angle > 1e-9)
	{
		FVec3 Side = Add(To, From, -Cos);
		if (Dot(Side, Side) < 1e-16)
		{
			FVec3 East;
			Sides(From, East, Side);
		}
		const double Along = Angle * Way(Time);
		Up = Add(Scaled(From, std::cos(Along)), Unit(Side), std::sin(Along));
	}
	if (Rise > 0.0) Up = Unit(Add(Up, Rush, Wear * (1.0 - std::exp(-Time / Wear)) * (1.0 - Way(Time))));

	// The circle above the place, which opens slowly and closes in the dive.
	const double Waited = std::max(0.0, Time - (Rise > 0.0 ? Turned - 1.5 : 0.0));
	const double Off = Aside * std::clamp(Point.Above - FallHeight, 0.0, Widest) / Zoomies::EquatorRadius * Ease(Waited / 7.0) * Near;
	FVec3 East, North;
	Sides(To, East, North);
	Up = Unit(Add(Add(Up, North, -Off * std::cos(Waited * Circling)), East, Off * std::sin(Waited * Circling)));

	Point.At = { std::atan2(Up.Y, Up.X) / Zoomies::Radians, std::asin(std::clamp(Up.Z, -1.0, 1.0)) / Zoomies::Radians, Ground + Point.Above };
	return Point;
}

void FTripPath::Land(double Ground)
{
	if (bDives) return;
	GroundTo = Ground;
	DiveAt = std::max(Clock, Turned);
	const double Before = 0.001, Start = std::log(Climb(DiveAt));
	const double Speed = (std::log(Climb(DiveAt + Before)) - std::log(Climb(DiveAt - Before))) / (2.0 * Before);
	const double End = std::log(FallHeight), EndSpeed = -FallSpeed / FallHeight;
	const double EndPull = -6.0 / FallHeight - EndSpeed * EndSpeed;
	DiveLength = 3.0 + 0.4 * (Start - End);

	// The curve of the fifth degree that has this place, speed and pull at both ends.
	const double T = DiveLength, Far = End - Start - Speed * T, Faster = EndSpeed - Speed;
	DiveCurve[0] = Start;
	DiveCurve[1] = Speed;
	DiveCurve[2] = 0.0;
	DiveCurve[3] = (10.0 * Far - 4.0 * Faster * T + 0.5 * EndPull * T * T) / (T * T * T);
	DiveCurve[4] = (-15.0 * Far + 7.0 * Faster * T - EndPull * T * T) / (T * T * T * T);
	DiveCurve[5] = (6.0 * Far - 3.0 * Faster * T + 0.5 * EndPull * T * T) / (T * T * T * T * T);
	bDives = true;
}

void FTripPath::Step(double Seconds)
{
	Clock += std::clamp(Seconds, 0.0, 0.1); // a freeze must not throw him across the globe
}

double FTripPath::GetProgress() const
{
	const auto Until = [this](double Time)
	{
		return Time < Turned ? 0.45 * Time / Turned : 0.75 - 0.30 * std::exp(-(Time - Turned) / 12.0);
	};
	if (!IsDiving()) return Until(Clock);
	const double Before = Until(DiveAt);
	return std::min(1.0, Before + (1.0 - Before) * (Clock - DiveAt) / DiveLength);
}
