// Where things are on Earth. Plain C++ without Unreal, so that it can be tested anywhere:
// see Tests/geo_test.cpp.
#pragma once

#include <cmath>
#include <cstddef>
#include <cstdint>

namespace Zoomies
{
	/** Degrees, and metres above the WGS84 ellipsoid. */
	struct FGeo
	{
		double Lon = 0.0;
		double Lat = 0.0;
		double Height = 0.0;
	};

	struct FVec3
	{
		double X = 0.0;
		double Y = 0.0;
		double Z = 0.0;
	};

	constexpr double Pi = 3.14159265358979323846;
	constexpr double Radians = Pi / 180.0;
	constexpr double EquatorRadius = 6378137.0;
	constexpr double PoleRadius = 6356752.3142451793;
	constexpr double Eccentricity2 = 1.0 - (PoleRadius * PoleRadius) / (EquatorRadius * EquatorRadius);

	inline FVec3 GeoToEcef(const FGeo& Geo)
	{
		const double Lat = Geo.Lat * Radians;
		const double Lon = Geo.Lon * Radians;
		const double Normal = EquatorRadius / std::sqrt(1.0 - Eccentricity2 * std::sin(Lat) * std::sin(Lat));
		return {
			(Normal + Geo.Height) * std::cos(Lat) * std::cos(Lon),
			(Normal + Geo.Height) * std::cos(Lat) * std::sin(Lon),
			(Normal * (1.0 - Eccentricity2) + Geo.Height) * std::sin(Lat) };
	}

	inline FGeo EcefToGeo(const FVec3& P)
	{
		const double Flat = std::hypot(P.X, P.Y);
		double Lat = std::atan2(P.Z, Flat * (1.0 - Eccentricity2));
		// Settles to well under a millimetre in a few rounds, at any height the game reaches.
		for (int Round = 0; Round < 6; ++Round)
		{
			const double Sin = std::sin(Lat);
			const double Normal = EquatorRadius / std::sqrt(1.0 - Eccentricity2 * Sin * Sin);
			Lat = std::atan2(P.Z + Eccentricity2 * Normal * Sin, Flat);
		}
		const double Sin = std::sin(Lat);
		const double Cos = std::cos(Lat);
		const double Normal = EquatorRadius / std::sqrt(1.0 - Eccentricity2 * Sin * Sin);
		// Written so that it holds at the poles, where Flat / Cos does not.
		const double Height = Flat * Cos + P.Z * Sin - Normal * (1.0 - Eccentricity2 * Sin * Sin);
		return { std::atan2(P.Y, P.X) / Radians, Lat / Radians, Height };
	}

	/**
	 * Unreal's world around one origin on Earth, exactly as Cesium's georeference lays it:
	 * centimetres, X east, Y south, Z up at the origin.
	 */
	class FFrame
	{
	public:
		FFrame() : FFrame(FGeo{}) {}

		explicit FFrame(const FGeo& InOrigin) : Origin(InOrigin), Centre(GeoToEcef(InOrigin))
		{
			const double SinLat = std::sin(InOrigin.Lat * Radians);
			const double CosLat = std::cos(InOrigin.Lat * Radians);
			const double SinLon = std::sin(InOrigin.Lon * Radians);
			const double CosLon = std::cos(InOrigin.Lon * Radians);
			East = { -SinLon, CosLon, 0.0 };
			South = { SinLat * CosLon, SinLat * SinLon, -CosLat };
			Up = { CosLat * CosLon, CosLat * SinLon, SinLat };
		}

		const FGeo& GetOrigin() const { return Origin; }

		FVec3 DirectionToWorld(const FVec3& D) const { return { Dot(D, East), Dot(D, South), Dot(D, Up) }; }

		FVec3 DirectionToEcef(const FVec3& W) const
		{
			return {
				East.X * W.X + South.X * W.Y + Up.X * W.Z,
				East.Y * W.X + South.Y * W.Y + Up.Y * W.Z,
				East.Z * W.X + South.Z * W.Y + Up.Z * W.Z };
		}

		FVec3 EcefToWorld(const FVec3& P) const
		{
			const FVec3 W = DirectionToWorld({ P.X - Centre.X, P.Y - Centre.Y, P.Z - Centre.Z });
			return { W.X * 100.0, W.Y * 100.0, W.Z * 100.0 };
		}

		FVec3 WorldToEcef(const FVec3& W) const
		{
			const FVec3 D = DirectionToEcef({ W.X / 100.0, W.Y / 100.0, W.Z / 100.0 });
			return { D.X + Centre.X, D.Y + Centre.Y, D.Z + Centre.Z };
		}

		FVec3 GeoToWorld(const FGeo& Geo) const { return EcefToWorld(GeoToEcef(Geo)); }
		FGeo WorldToGeo(const FVec3& World) const { return EcefToGeo(WorldToEcef(World)); }

		/** The world direction straight up, away from the ground, at a world position. */
		FVec3 UpAt(const FVec3& World) const
		{
			const FGeo Geo = WorldToGeo(World);
			const double Lat = Geo.Lat * Radians;
			const double Lon = Geo.Lon * Radians;
			return DirectionToWorld({ std::cos(Lat) * std::cos(Lon), std::cos(Lat) * std::sin(Lon), std::sin(Lat) });
		}

	private:
		static double Dot(const FVec3& A, const FVec3& B) { return A.X * B.X + A.Y * B.Y + A.Z * B.Z; }

		FGeo Origin;
		FVec3 Centre;
		FVec3 East;
		FVec3 South;
		FVec3 Up;
	};

	constexpr std::size_t GeoidBytes = 360 * 181 * 2;

	/**
	 * How far sea level (EGM96) lies above the ellipsoid, in metres. The table has one signed
	 * 16-bit value in centimetres per degree, from the south pole up, eastward from longitude -180.
	 */
	inline double SeaLevel(const std::uint8_t* Table, double Lat, double Lon)
	{
		const double X = std::fmod(std::fmod(Lon + 180.0, 360.0) + 360.0, 360.0);
		const double Y = std::fmin(180.0, std::fmax(0.0, Lat + 90.0));
		const int Left = static_cast<int>(X) % 360;
		const int Lower = static_cast<int>(Y);
		const int Right = (Left + 1) % 360;
		const int Upper = Lower < 180 ? Lower + 1 : 180;
		const auto Value = [Table](int Column, int Row)
		{
			const std::uint8_t* At = Table + (Row * 360 + Column) * 2;
			return static_cast<std::int16_t>(static_cast<std::uint16_t>(At[0] | (At[1] << 8))) / 100.0;
		};
		const double Across = X - std::floor(X);
		const double Along = Y - Lower;
		const double Low = Value(Left, Lower) + (Value(Right, Lower) - Value(Left, Lower)) * Across;
		const double High = Value(Left, Upper) + (Value(Right, Upper) - Value(Left, Upper)) * Across;
		return Low + (High - Low) * Along;
	}
}
