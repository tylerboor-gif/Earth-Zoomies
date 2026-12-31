#pragma once

#include "CoreMinimal.h"

/**
 * The place files take the Earth for a ball. It is a little flat, so that a tile would come out some metres too narrow or too deep, and neighbours
 * would overlap or leave a crack. Metres east and south of the middle of a tile grow or shrink by up to half a percent.
 */
inline FTransform OnEarth(FTransform Middle, double Lat)
{
	constexpr double Flat = .00669438;
	const double Sine = FMath::Sin(FMath::DegreesToRadians(Lat)), Root = FMath::Sqrt(1.0 - Flat * Sine * Sine);
	Middle.SetScale3D(FVector(1.0 / Root, (1.0 - Flat) / (Root * Root * Root), 1.0));
	return Middle;
}
