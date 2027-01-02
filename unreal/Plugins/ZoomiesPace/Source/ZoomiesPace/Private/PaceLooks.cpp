#include "PaceLooks.h"

#include "../Core/Pace.h"
#include "HAL/IConsoleManager.h"
#include "Scalability.h"
#include "ZoomiesCoreLog.h"

TConstArrayView<FPaceLook> PaceLooks::All()
{
	static const FPaceLook Looks[] =
	{
		//                 bouncing  shadows                  trees  reach  pixels, smoothing     ground  in the wonders  sky
		{ TEXT("rich"),      false,  4, 2048, 1200.f, true,  1.f,   1.2f,  1.3f, 3.2f, 3, 3.2f,  .8,     3, 0.f, 1.f,    3 },
		{ TEXT("normal"),    false,  4, 2048, 900.f,  true,  .8f,   1.f,   .9f,  1.8f, 2, 2.f,   1.0,    2, 0.f, 1.f,    2 },
		{ TEXT("lighter"),   false,  3, 2048, 700.f,  true,  .6f,   .8f,   .75f, 1.5f, 2, 1.6f,  1.4,    2, 1.f, 1.5f,   1 },
		{ TEXT("light"),     false,  3, 1024, 500.f,  false, .45f,  .65f,  .6f,  1.2f, 1, 1.3f,  2.0,    1, 1.f, 2.f,    1 },
		{ TEXT("lightest"),  false,  2, 1024, 350.f,  false, .3f,   .5f,   .45f, .9f,  1, 1.3f,  2.5,    1, 2.f, 3.f,    0 },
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

bool PaceLooks::HasSky()
{
	return IConsoleManager::Get().FindConsoleVariable(Sky) != nullptr;
}

void PaceLooks::Prepare()
{
	// "Epic", what a game starts with if nobody asks, is for cards several times as fast. One level down looks the same at
	// this size. Never lower the effects any further: that changes the materials' quality, and all of them would compile again.
	Scalability::FQualityLevels Levels = Scalability::GetQualityLevels();
	Levels.AntiAliasingQuality = Levels.ShadowQuality = Levels.GlobalIlluminationQuality = Levels.ReflectionQuality = 2;
	Levels.PostProcessQuality = Levels.EffectsQuality = 2;
	Scalability::SetQualityLevels(Levels);

	// The sharpness follows the graphics chip's load by itself. Aiming at sixty frames a second, it gave up half of the
	// picture's width for them. Fifty and sharp look better.
	Set(TEXT("r.DynamicRes.OperationMode"), 2);
	Set(TEXT("r.DynamicRes.FrameTimeBudget"), 1000.f / 50);
	// Where there is time to spare, not more than sixty: that keeps the Mac cooler.
	Set(TEXT("t.MaxFPS"), 60);
	Set(TEXT("csv.BlockOnCaptureEnd"), 0);

	// Where someone moves, the picture has nothing to go by but this frame. Smooth his edges there as well as Unreal can.
	Set(TEXT("r.TSR.RejectionAntiAliasingQuality"), 2);
	// It looks for what was hidden a second ago, at a price. In flight nothing comes back.
	Set(TEXT("r.TSR.Resurrection"), 0);
	// All smoothing takes a little of the edge off. Not more than this, or hair gets a rim.
	Set(TEXT("r.Tonemapper.Sharpen"), .35f);
	// Reflections and shade in corners cost a quarter of a millisecond together, so every look has them. With one ray
	// for each pixel the windows had dots; now there are four, spread over a few frames.
	Set(TEXT("r.SSR.Quality"), 3);
	Set(TEXT("r.SSR.Temporal"), 1);
	// Trees and homes without Nanite also cast shadows on finished land. Into the coarsest maps, which hardly anything reads,
	// that overran one of Unreal's lists in number 8. Epic's own note says that leaving them out there saves much.
	Set(TEXT("r.Shadow.Virtual.NonNanite.IncludeInCoarsePages"), 0);
	// ZoomiesPace chooses the moments itself: see IsTimeToTidy.
	Set(TEXT("gc.TimeBetweenPurgingPendingKillObjects"), 1e6f);
	// From space the air is measured along each line of sight, with a random offset. Too few steps make the globe grainy.
	// Near the ground Unreal uses a small table instead, so this costs nothing there. ZoomiesGlobe asks for the steps.
	Set(TEXT("r.SkyAtmosphere.SampleCountMax"), 128);
	Set(TEXT("r.SkyAtmosphere.DistanceToSampleCountMax"), 30);
}

void PaceLooks::Apply(const FPaceLook& Look, bool bFinished, bool bAll)
{
	// Finished models have all that Lumen and the virtual shadows need. What is made while flying has not.
	const bool bBouncing = bFinished || Look.bBouncing;
	Set(TEXT("r.Lumen.DiffuseIndirect.Allow"), bBouncing);
	Set(TEXT("r.Lumen.Reflections.Allow"), bBouncing);
	Set(TEXT("r.DistanceFieldAO"), 0);
	Scalability::FQualityLevels Levels = Scalability::GetQualityLevels();
	if (Levels.GlobalIlluminationQuality != Look.WonderLight || Levels.AntiAliasingQuality != Look.Smoothing)
	{
		Levels.GlobalIlluminationQuality = Look.WonderLight;
		Levels.AntiAliasingQuality = Look.Smoothing;
		Scalability::SetQualityLevels(Levels);
	}
	Set(TEXT("r.Shadow.Virtual.ResolutionLodBiasDirectional"), Look.WonderShadows);
	Set(TEXT("r.Shadow.Virtual.ResolutionLodBiasLocal"), Look.WonderShadows);
	Set(TEXT("r.Nanite.MaxPixelsPerEdge"), Look.Triangles);
	// Clouds and all other light belong to ZoomiesSky, if it is there. Else Unreal's own choice for a sky whose light nothing holds back.
	if (HasSky()) Set(Sky, Look.Sky);
	else Set(TEXT("r.SkylightIntensityMultiplier"), bBouncing ? 1.f : .8f);

	Set(TEXT("r.Shadow.CSM.MaxCascades"), Look.Cascades);
	// The fine shade right where things touch, which ZoomiesSky asks for. It is looked for at every pixel.
	Set(TEXT("r.ContactShadows"), Look.bTouch);
	Set(TEXT("r.Shadow.MaxCSMResolution"), Look.Sharpness);
	Set(TEXT("r.ViewDistanceScale"), Look.Reach);
	if (!bAll) return;
	Set(TEXT("r.Shadow.Virtual.Enable"), bFinished);
	Set(TEXT("foliage.LODDistanceScale"), Look.Trees);
}

double PaceLooks::SetWindow(const FPaceLook& Look, double Width, double Height, bool bWhole)
{
	// Every pixel of a very big screen would take several frames' time, even for someone who asked for a sharp picture.
	const float Least = bWhole ? Look.Most : Look.Least;
	const ZoomiesPace::FPaceShare Share = ZoomiesPace::ShareOf(Least, Look.Most, Look.Work, Width, Height);
	Set(TEXT("r.SecondaryScreenPercentage.GameViewport"), static_cast<float>(Share.Whole));
	Set(TEXT("r.DynamicRes.MinScreenPercentage"), static_cast<float>(Share.Least));
	Set(TEXT("r.DynamicRes.MaxScreenPercentage"), static_cast<float>(Share.Most));
	return Share.Least;
}

void PaceLooks::SetHeight(const FPaceLook& Look, double Height)
{
	// The sun's light says 5 km; this is a share of that. In steps of a tenth, so that the shadows don't swim.
	constexpr double Farthest = 5000;
	const double Reach = FMath::Clamp(Look.ShadowReach + 4 * FMath::Max(0.0, Height), 100.0, Farthest);
	const double Step = FMath::Exp2(FMath::RoundToDouble(FMath::Log2(Reach / Farthest) * 7) / 7);
	Set(TEXT("r.Shadow.DistanceScale"), static_cast<float>(FMath::Min(Step, 1.0)));
}
