#pragma once

#include "CoreMinimal.h"

/** How rich the picture is, from the richest to the lightest. What disappears first is what nobody misses in a small picture. */
struct FPaceLook
{
	const TCHAR* Name;
	/** Light that bounces (Lumen). On Earth it finds little to work with: homes and ground are made while flying and have no distance fields. */
	bool bBouncing;
	/** The sun's shadows on Earth: how many maps, how sharp, and how far they reach from someone in the street, in metres. */
	int32 Cascades, Sharpness;
	float ShadowReach;
	/** Fine shade where things touch. */
	bool bTouch;
	/** How far off trees and cars keep their finer forms, and how far off small things are drawn. 1 is as they were made. */
	float Trees, Reach;
	/** Millions of pixels drawn at least and at most. In between, the graphics chip's load decides, frame by frame. */
	float Least, Most;
	/** Unreal's level for the smoothing. 2 took 3 ms of every frame on an M2 Pro in a window of 1440 by 900; 3 keeps four times as much. */
	int32 Smoothing;
	/** Millions of pixels that the smoothing works on, at most. A bigger window is stretched to its size at the end. */
	float Work;
	/** How much coarser than usual the ground may be. */
	double Ground;
	/** Where everything is a finished model: Unreal's level for the light that bounces, 2 is "High", and by how many halvings the shadows are coarser. */
	int32 WonderLight;
	float WonderShadows;
	/** How many pixels long the triangles are that Nanite draws there. Finding and drawing them took 7 ms of 31 over the test area in number 8, at 1. */
	float Triangles;
	/** How much ZoomiesSky may do: 0 without clouds that have depth, 3 everything. */
	int32 Sky;
};

namespace PaceLooks
{
	TConstArrayView<FPaceLook> All();
	/** What an M2 Pro begins with. Nothing richer is tried by itself until a flight on a real Mac says what that would cost. */
	constexpr int32 First = 1;
	/** And over finished land. Number 8 began with "normal" there: 28 to 35 ms on the chip for each frame. */
	constexpr int32 FirstFinished = 2;

	/** ZoomiesSky's own console variable. The two plugins need nothing else of each other. */
	inline const TCHAR* const Sky = TEXT("zoomies.Sky");
	bool HasSky();

	/** Everything that is the same in every look. Once, before the first Apply. */
	void Prepare();
	/** bFinished: all around was made in advance, as in the wonders. bAll: also what makes Unreal rebuild all it draws, which can take a tenth of a second or more. */
	void Apply(const FPaceLook& Look, bool bFinished, bool bAll);
	/** Fits the sharpness to the window. bWhole: always as sharp as this look can be. Returns the least share in percent. */
	double SetWindow(const FPaceLook& Look, double Width, double Height, bool bWhole);
	/** The sun's shadows reach further from high up, where they are seen from afar and there is less to cast them. Metres over the ground. */
	void SetHeight(const FPaceLook& Look, double Height);
	/** Sets one of Unreal's console variables. Does nothing if it has that value already. */
	void Set(const TCHAR* Name, float Value);
}
