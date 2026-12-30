#include "PaceLooks.h"

#include "HAL/IConsoleManager.h"
#include "Scalability.h"
#include "ZoomiesCoreLog.h"

TConstArrayView<FPaceLook> PaceLooks::All()
{
	static const FPaceLook Looks[] =
	{
		//                 bouncing  shadows           trees  reach  sharpness  ground  reflections, corners  in the wonders
		{ TEXT("rich"),      true,   4, 2048, 1200.f,  1.f,   1.f,   60, 80,    1.0,    true,  true,          2, 0.f },
		{ TEXT("normal"),    false,  4, 2048, 900.f,   .8f,   1.f,   50, 67,    1.0,    true,  true,          2, 0.f },
		{ TEXT("lighter"),   false,  3, 2048, 700.f,   .65f,  .8f,   50, 60,    1.4,    false, true,          2, 1.f },
		{ TEXT("light"),     false,  3, 1024, 500.f,   .5f,   .65f,  45, 57,    2.0,    false, true,          1, 1.f },
		{ TEXT("lightest"),  false,  2, 1024, 350.f,   .35f,  .5f,   40, 50,    2.5,    false, false,         1, 2.f },
	};
	return Looks;
}

void PaceLooks::Set(const TCHAR* Name, float Value)
{
	IConsoleVariable* const Variable = IConsoleManager::Get().FindConsoleVariable(Name);
	if (!Variable)
	{
		UE_LOG(LogZoomies, Warning, TEXT("Settings: this Unreal has no %s"), Name);
		return;
	}
	// Some of them rebuild everything even if nothing changes. SetByCode, because the project's own settings outrank anything less.
	if (!FMath::IsNearlyEqual(Variable->GetFloat(), Value, 1e-4f)) Variable->Set(Value, ECVF_SetByCode);
}

void PaceLooks::Prepare()
{
	// "Epic", what a game starts with if nobody asks, is for cards several times as fast. One level down looks the same at
	// this size. Never lower the effects any further: that changes the materials' quality, and all of them would compile again.
	Scalability::FQualityLevels Levels = Scalability::GetQualityLevels();
	Levels.AntiAliasingQuality = Levels.ShadowQuality = Levels.GlobalIlluminationQuality = Levels.ReflectionQuality = 2;
	Levels.PostProcessQuality = Levels.EffectsQuality = 2;
	Scalability::SetQualityLevels(Levels);

	// The sharpness follows the graphics chip's load by itself.
	Set(TEXT("r.DynamicRes.OperationMode"), 2);
	Set(TEXT("r.DynamicRes.FrameTimeBudget"), 1000.f / 60);
	// Steady sixty feels better than a rate that jumps, and keeps the Mac cooler.
	Set(TEXT("t.MaxFPS"), 60);
	Set(TEXT("csv.BlockOnCaptureEnd"), 0);
}

void PaceLooks::Apply(const FPaceLook& Look, bool bInWonder, bool bAll)
{
	// The wonders are finished models with all that Lumen and the virtual shadows need. What stands on Earth is not.
	const bool bBouncing = bInWonder || Look.bBouncing;
	Set(TEXT("r.Lumen.DiffuseIndirect.Allow"), bBouncing);
	Set(TEXT("r.Lumen.Reflections.Allow"), bBouncing);
	Set(TEXT("r.DistanceFieldAO"), 0);
	Scalability::FQualityLevels Levels = Scalability::GetQualityLevels();
	if (Levels.GlobalIlluminationQuality != Look.WonderLight)
	{
		Levels.GlobalIlluminationQuality = Look.WonderLight;
		Scalability::SetQualityLevels(Levels);
	}
	Set(TEXT("r.Shadow.Virtual.ResolutionLodBiasDirectional"), Look.WonderShadows);
	Set(TEXT("r.Shadow.Virtual.ResolutionLodBiasLocal"), Look.WonderShadows);
	// Unreal's own choice for a sky whose light nothing holds back.
	Set(TEXT("r.SkylightIntensityMultiplier"), bBouncing ? 1.f : .8f);
	Set(TEXT("r.SSR.Quality"), Look.bReflections ? 2 : 0);
	Set(TEXT("r.AmbientOcclusionLevels"), Look.bCorners ? -1 : 0);

	Set(TEXT("r.Shadow.CSM.MaxCascades"), Look.Cascades);
	Set(TEXT("r.Shadow.MaxCSMResolution"), Look.Sharpness);
	Set(TEXT("r.ViewDistanceScale"), Look.Reach);
	Set(TEXT("r.DynamicRes.MinScreenPercentage"), Look.Least);
	Set(TEXT("r.DynamicRes.MaxScreenPercentage"), Look.Most);
	if (!bAll) return;
	Set(TEXT("r.Shadow.Virtual.Enable"), bInWonder);
	Set(TEXT("foliage.LODDistanceScale"), Look.Trees);
}

void PaceLooks::SetHeight(const FPaceLook& Look, double Height)
{
	// The sun's light says 5 km; this is a share of that. In steps of a tenth, so that the shadows don't swim.
	constexpr double Farthest = 5000;
	const double Reach = FMath::Clamp(Look.ShadowReach + 4 * FMath::Max(0.0, Height), 100.0, Farthest);
	const double Step = FMath::Exp2(FMath::RoundToDouble(FMath::Log2(Reach / Farthest) * 7) / 7);
	Set(TEXT("r.Shadow.DistanceScale"), static_cast<float>(FMath::Min(Step, 1.0)));
}
