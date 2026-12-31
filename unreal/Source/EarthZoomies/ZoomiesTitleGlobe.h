#pragma once

#include "CoreMinimal.h"
#include "Styling/SlateBrush.h"
#include "UObject/StrongObjectPtr.h"

class UMaterialInstanceDynamic;
class UMaterialInterface;
struct FZoomiesPlanetView;

/** The drawn Earth behind the welcome screen. Its material comes from ZoomiesScreens. */
class FZoomiesTitleGlobe
{
public:
	FZoomiesTitleGlobe();
	/** Null while there is nothing to show: not made on this computer, or its shader isn't ready. */
	const FSlateBrush* GetBrush() const;
	void Show(const FZoomiesPlanetView& View, float Aspect);

private:
	TStrongObjectPtr<UMaterialInterface> Material;
	TStrongObjectPtr<UMaterialInstanceDynamic> Drawn;
	FSlateBrush Brush;
	int32 Tries = 0;
};
