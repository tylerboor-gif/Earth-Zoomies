#include "ZoomiesTitleGlobe.h"

#include "HAL/PlatformTime.h"
#include "Materials/MaterialInstanceDynamic.h"
#include "Misc/PackageName.h"
#include "UObject/Package.h"
#include "ZoomiesCoreLog.h"
#include "ZoomiesPlanetView.h"

FZoomiesTitleGlobe::FZoomiesTitleGlobe()
{
	const FString Path(TEXT("/ZoomiesScreens/Globe/M_Globe"));
	if (FPackageName::DoesPackageExist(Path)) Material.Reset(LoadObject<UMaterialInterface>(nullptr, *Path));
	if (!Material)
	{
		UE_LOG(LogZoomies, Warning, TEXT("The drawn globe is missing. The welcome screen shows the real one."));
		return;
	}
	// Unreal makes a shader when something is first drawn with it, and GetBrush draws nothing before the shader is there.
	const double Start = FPlatformTime::Seconds();
	Material->EnsureIsComplete();
	UE_LOG(LogZoomies, Log, TEXT("The drawn globe is %s after %.1f s"), Material->IsComplete() ? TEXT("ready") : TEXT("NOT ready"), FPlatformTime::Seconds() - Start);
	Drawn.Reset(UMaterialInstanceDynamic::Create(Material.Get(), GetTransientPackage()));
	Brush.SetResourceObject(Drawn.Get());
	Brush.DrawAs = ESlateBrushDrawType::Image;
	Brush.ImageSize = FVector2f(64, 64);
}

const FSlateBrush* FZoomiesTitleGlobe::GetBrush() const
{
	// Before that, Unreal would draw its grey checkered stand-in.
	return Drawn && !Material->IsCompiling() && Material->IsComplete() ? &Brush : nullptr;
}

void FZoomiesTitleGlobe::Show(const FZoomiesPlanetView& View, float Aspect)
{
	if (!Drawn) return;
	// Another picture quality has a shader of its own. A broken one must not be tried for ever.
	if (!Material->IsComplete() && !Material->IsCompiling() && Tries < 3)
	{
		++Tries;
		Material->CacheShaders();
	}
	Drawn->SetScalarParameterValue(TEXT("Aspect"), Aspect);
	Drawn->SetScalarParameterValue(TEXT("Lat"), FMath::DegreesToRadians(View.Lat));
	Drawn->SetScalarParameterValue(TEXT("Lon"), FMath::DegreesToRadians(FMath::UnwindDegrees(View.Lon)));
	Drawn->SetScalarParameterValue(TEXT("Distance"), View.Distance);
	Drawn->SetScalarParameterValue(TEXT("Radius"), View.Radius);
	Drawn->SetScalarParameterValue(TEXT("X"), View.X);
	Drawn->SetScalarParameterValue(TEXT("Y"), View.Y);
}
