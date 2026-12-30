#pragma once

#include "CoreMinimal.h"

/** Where the wonders and their gates are, the same as in the browser game (src/wonders/<name>-layout.js). Metres; x east, y up, z south. */
struct FWonderFacts
{
	const TCHAR* Id;
	const TCHAR* Title;
	double Lat, Lon;
	double Base;                          // the ground there, above the sea
	double High, HighWide, HighHigh, Tilt; // the sky gate: height above the ground, radii, and how far it leans back in degrees
	double Low, LowWide, LowHigh, LowEast; // the low gate. One that stands to the east of the middle also faces east
	FVector Entry;                        // where one arrives inside
	FVector2D Ahead;                      // the way one faces then: east, south
	FVector Exit;                         // the gate back
	FVector2D Outward;                    // the way through it
	double ExitWide, ExitHigh;
	double Reach, ReachSouth, Top;        // the wonder ends this far from (0, ReachSouth), and this high up
	FLinearColor Warm, Cool;
};

inline TConstArrayView<FWonderFacts> AllWonders()
{
	static const FWonderFacts List[] = {
		{ TEXT("Babylon"), TEXT("Hanging Gardens of Babylon"), 32.5421, 44.4210, 32, 170, 52, 36, 24, 26, 28, 24, 0,
			{ 0, 54, 111 }, { 0, -1 }, { 0, 76, 163 }, { 0, 1 }, 36, 29, 950, 0, 720, { .28f, .92f, .86f }, { 1, .78f, .32f } },
		{ TEXT("Rhodes"), TEXT("Colossus of Rhodes"), 36.4510, 28.2278, 2, 145, 52, 36, 22, 26, 28, 24, 0,
			{ 0, 46, -124 }, { 0, 1 }, { 0, 74, -185 }, { 0, -1 }, 38, 30, 1050, 0, 750, { .22f, .78f, 1 }, { 1, .82f, .34f } },
		{ TEXT("Giza"), TEXT("Great Pyramid of Giza"), 29.9792, 31.1342, 64, 165, 54, 38, 20, 28, 30, 24, 140,
			{ 350, 56, 0 }, { -1, 0 }, { 420, 78, 0 }, { 1, 0 }, 38, 30, 1250, 0, 820, { 1, .80f, .28f }, { .24f, .84f, .92f } },
		{ TEXT("Pharos"), TEXT("Lighthouse of Alexandria"), 31.2140, 29.8856, 2, 160, 52, 36, 22, 26, 28, 24, 0,
			{ 262, 50, -131 }, { -.894, .447 }, { 354, 58, -177 }, { .894, -.447 }, 36, 29, 1350, 250, 820, { 1, .56f, .24f }, { .50f, .44f, 1 } },
		{ TEXT("Olympia"), TEXT("Statue of Zeus at Olympia"), 37.6379, 21.6300, 42, 160, 52, 36, 20, 28, 28, 24, 0,
			{ 262, 40, 6 }, { -1, 0 }, { 356, 54, 6 }, { 1, 0 }, 36, 29, 1150, 0, 780, { 1, .80f, .38f }, { .55f, .75f, 1 } },
		{ TEXT("Mausoleum"), TEXT("Mausoleum at Halicarnassus"), 37.0379, 27.4241, 0, 190, 52, 36, 20, 58, 28, 24, 0,
			{ -150, 92, 262 }, { .5, -.866 }, { -212, 104, 369 }, { -.5, .866 }, 36, 29, 1250, 200, 800, { .62f, .76f, 1 }, { 1, .70f, .36f } },
		{ TEXT("Artemis"), TEXT("Temple of Artemis at Ephesus"), 37.9497, 27.3639, 4, 165, 52, 36, 20, 30, 28, 24, 0,
			{ -273.9, 30, 122.3 }, { .9131, -.4078 }, { -383.5, 48, 171.3 }, { -.9131, .4078 }, 36, 29, 1150, 0, 780, { 1, .72f, .82f }, { .68f, .90f, .60f } },
	};
	return List;
}

namespace WonderSpace
{
	/** Metres east, up and south as Unreal's centimetres. */
	inline FVector Point(const FVector& P) { return FVector(P.X, P.Z, P.Y) * 100.0; }
	inline FVector Flat(const FVector2D& Way) { return FVector(Way.X, Way.Y, 0).GetSafeNormal(); }
}
