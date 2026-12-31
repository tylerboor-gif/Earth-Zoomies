#include "ZoomiesPace.h"

#include "AssetCompilingManager.h"
#include "DynamicResolutionState.h"
#include "Engine/Engine.h"
#include "Engine/GameViewportClient.h"
#include "Engine/World.h"
#include "HAL/PlatformMemory.h"
#include "Misc/App.h"
#include "Misc/CommandLine.h"
#include "Misc/Parse.h"
#include "Misc/ConfigCacheIni.h"
#include "Misc/Paths.h"
#include "../Core/Pace.h"
#include "PaceLooks.h"
#include "PipelineStateCache.h"
#include "ProfilingDebugging/CsvProfiler.h"
#include "RenderTimer.h"
#include "RHI.h"
#include "ShaderCompiler.h"
#include "Styling/CoreStyle.h"
#include "UObject/UObjectGlobals.h"
#include "Widgets/Text/STextBlock.h"
#include "ZoomiesCoreLog.h"
#include "ZoomiesWork.h"

#define LOCTEXT_NAMESPACE "ZoomiesPace"

using namespace ZoomiesPace;

namespace
{
	const TCHAR* const Section = TEXT("ZoomiesPace");
	/** Raise it when the looks change, so that every computer begins anew. */
	constexpr int32 Version = 1;
	/** Milliseconds. A frame longer than this is felt. */
	constexpr double Felt = 50;
	/** Seconds for one line in the log, and for one recording. */
	constexpr double Line = 10, Recording = 40;
	constexpr int32 Recordings = 4, Freezes = 40;
	/** Seconds without any compiling before the frame rate says something about the settings again. */
	constexpr double Calm = 10;
	/**
	 * Off until the game has flown on a real Mac. The comparisons switch Lumen and virtual shadow maps on for a moment,
	 * and a first flight has enough to prove already.
	 */
	constexpr bool bComparisons = false;

	const TCHAR* NameOf(EPacePart Part)
	{
		switch (Part)
		{
		case EPacePart::Game: return TEXT("the game's thread");
		case EPacePart::Render: return TEXT("Unreal's drawing thread");
		case EPacePart::Metal: return TEXT("the Metal thread");
		case EPacePart::Graphics: return TEXT("the graphics chip");
		default: return TEXT("nothing");
		}
	}

	int32 ShadersLeft()
	{
#if WITH_EDITOR
		return GShaderCompilingManager ? GShaderCompilingManager->GetNumRemainingJobs() + GShaderCompilingManager->GetNumPendingJobs() : 0;
#else
		return 0;
#endif
	}

	/** Shaders, textures and models that Unreal still makes ready. All of the computer is busy with them, mostly on the first run. */
	bool IsCompiling() { return FAssetCompilingManager::Get().GetNumRemainingAssets() > 0; }

	double Sharpness()
	{
		FDynamicResolutionStateInfos Infos;
		GEngine->GetDynamicResolutionCurrentStateInfos(Infos);
		return Infos.Status == EDynamicResolutionStatus::Enabled ? Infos.ResolutionFractionApproximations[GDynamicPrimaryResolutionFraction] * 100.0 : 0.0;
	}

	/** Something else to try behind the menu, to learn what it costs on this computer. */
	struct FTrial { const TCHAR* Name; TArray<TPair<const TCHAR*, float>> Settings; bool bSlow; };
	const TArray<FTrial>& Trials()
	{
		static const TArray<FTrial> All =
		{
			{ TEXT("no shadows from the sun"), { { TEXT("r.ShadowQuality"), 0.f } }, false },
			{ TEXT("no trees, cars or street things"), { { TEXT("ShowFlag.InstancedStaticMeshes"), 0.f } }, false },
			{ TEXT("with Lumen"), { { TEXT("r.Lumen.DiffuseIndirect.Allow"), 1.f }, { TEXT("r.Lumen.Reflections.Allow"), 1.f } }, true },
			{ TEXT("trees lighter by half"), { { TEXT("foliage.LODDistanceScale"), .4f } }, true },
			{ TEXT("with virtual shadow maps"), { { TEXT("r.Shadow.Virtual.Enable"), 1.f } }, true },
		};
		return All;
	}
}

struct FZoomiesPaceInner
{
	FPaceJudge Judge{ PaceLooks::All().Num() };
	bool bWonder = false;
	bool bDeparted = false;

	double Height = 0;
	uint64 LastFlown = 0;
	/** Seconds since the last departure, flying. */
	double Flown = 0;
	/** No judging before this, in Flown: the first moments belong to loading. */
	double Quiet = 0;
	/** Something compiled during this flight, so it says little about this computer. */
	bool bCompiled = false;
	int32 Flights = 0;

	FPaceFrames Seen;
	double Resolution = 0;
	double Graphics[4] = {};
	int32 Told = 0, Untold = 0;

	TArray<FZoomiesWork::FDone> Before;
	uint32 Pipelines = 0;
	double CollectingSince = 0, Collected = 0;
	FDelegateHandle CollectBegins, CollectEnds, TicksBegin, TicksEnd;
	/** Everything in the world that moves by itself, except what has a name of its own. */
	TUniquePtr<FZoomiesWork> Ticks;

	int32 Recorded = 0;
	bool bRecording = false;
	/** In Flown. */
	double RecordedUntil = 0;

	/** The trial that runs. -1: the picture as it is, before the first. */
	int32 Trial = -1;
	bool bComparing = false, bTrying = false;
	double Since = 0, Rested = 0;
	FPaceFrames Compared;
	double Usual = 0;

	TSharedPtr<SWidget> Words;
};

UZoomiesPace* UZoomiesPace::Get(const UObject* WorldContext)
{
	const UWorld* World = GEngine ? GEngine->GetWorldFromContextObject(WorldContext, EGetWorldErrorMode::ReturnNull) : nullptr;
	return World ? World->GetSubsystem<UZoomiesPace>() : nullptr;
}

bool UZoomiesPace::ShouldCreateSubsystem(UObject* Outer) const
{
	const UWorld* World = Cast<UWorld>(Outer);
	return World && World->IsGameWorld() && !FParse::Param(FCommandLine::Get(), TEXT("NoPace")) && !IsRunningCommandlet() && !IsRunningDedicatedServer() && Super::ShouldCreateSubsystem(Outer);
}

TStatId UZoomiesPace::GetStatId() const
{
	RETURN_QUICK_DECLARE_CYCLE_STAT(UZoomiesPace, STATGROUP_Tickables);
}

const FPaceLook& UZoomiesPace::Look() const
{
	return PaceLooks::All()[Inner->Judge.GetStep()];
}

void UZoomiesPace::OnWorldBeginPlay(UWorld& World)
{
	Super::OnWorldBeginPlay(World);
	Inner = MakeShared<FZoomiesPaceInner>();

	int32 Known = 0, Step = PaceLooks::First;
	GConfig->GetInt(Section, TEXT("Version"), Known, GGameUserSettingsIni);
	if (Known == Version) GConfig->GetInt(Section, TEXT("Look"), Step, GGameUserSettingsIni);
	Inner->Judge.Remember(Step, PaceLooks::First);

	PaceLooks::Prepare();
	PaceLooks::Apply(Look(), false, true);
	UE_LOG(LogZoomies, Log, TEXT("Settings: beginning with the look \"%s\""), Look().Name);

	const TWeakPtr<FZoomiesPaceInner> Weak = Inner;
	Inner->CollectBegins = FCoreUObjectDelegates::GetPreGarbageCollectDelegate().AddLambda([Weak]
	{
		if (const TSharedPtr<FZoomiesPaceInner> Mine = Weak.Pin()) Mine->CollectingSince = FPlatformTime::Seconds();
	});
	Inner->CollectEnds = FCoreUObjectDelegates::GetPostGarbageCollect().AddLambda([Weak]
	{
		if (const TSharedPtr<FZoomiesPaceInner> Mine = Weak.Pin()) Mine->Collected += (FPlatformTime::Seconds() - Mine->CollectingSince) * 1000;
	});

	const auto OfThis = [Mine = TWeakObjectPtr<UWorld>(&World)](const UWorld* Ticking) { return Mine.Get() == Ticking; };
	Inner->TicksBegin = FWorldDelegates::OnWorldPreActorTick.AddLambda([Weak, OfThis](UWorld* Ticking, ELevelTick, float)
	{
		const TSharedPtr<FZoomiesPaceInner> Mine = Weak.Pin();
		if (!Mine || !OfThis(Ticking)) return;
		// The old one first: they must end in the opposite order of their beginning.
		Mine->Ticks.Reset();
		Mine->Ticks = MakeUnique<FZoomiesWork>(TEXT("physics and all that moves"));
	});
	Inner->TicksEnd = FWorldDelegates::OnWorldPostActorTick.AddLambda([Weak, OfThis](UWorld* Ticking, ELevelTick, float)
	{
		if (const TSharedPtr<FZoomiesPaceInner> Mine = Weak.Pin(); Mine && OfThis(Ticking)) Mine->Ticks.Reset();
	});

	if (UGameViewportClient* View = World.GetGameViewport())
	{
		const auto Text = [Weak]() -> FText
		{
			const TSharedPtr<FZoomiesPaceInner> Mine = Weak.Pin();
			if (!Mine) return FText::GetEmpty();
			if (const int32 Left = ShadersLeft(); Left > 20)
			{
				return FText::Format(LOCTEXT("Preparing", "Unreal is preparing {0} shaders. This happens once, and the game stutters until it is done."), Left);
			}
			return Mine->bTrying ? LOCTEXT("Trying", "Testing what this Mac can draw") : FText::GetEmpty();
		};
		Inner->Words = SNew(STextBlock)
			.Visibility(EVisibility::HitTestInvisible)
			.Font(FCoreStyle::GetDefaultFontStyle("Regular", 10))
			.ColorAndOpacity(FLinearColor(1, 1, 1, .8f))
			.ShadowOffset(FVector2D(1, 1))
			.Margin(FMargin(12, 8))
			.Text_Lambda(Text);
		View->AddViewportWidgetContent(Inner->Words.ToSharedRef(), 20);
	}
}

void UZoomiesPace::Deinitialize()
{
	if (Inner)
	{
		StopRecording();
		EndFlight();
		FCoreUObjectDelegates::GetPreGarbageCollectDelegate().Remove(Inner->CollectBegins);
		FCoreUObjectDelegates::GetPostGarbageCollect().Remove(Inner->CollectEnds);
		FWorldDelegates::OnWorldPreActorTick.Remove(Inner->TicksBegin);
		FWorldDelegates::OnWorldPostActorTick.Remove(Inner->TicksEnd);
		if (UGameViewportClient* View = GetWorld()->GetGameViewport(); View && Inner->Words) View->RemoveViewportWidgetContent(Inner->Words.ToSharedRef());
		Inner.Reset();
	}
	Super::Deinitialize();
}

/** Decides what the next flight begins with, and remembers it for the next start of the game. */
void UZoomiesPace::EndFlight()
{
	const int32 Before = Inner->Judge.GetBegin();
	const bool bChanged = Inner->Judge.GetStep() != Before;
	Inner->Judge.Rest(!Inner->bCompiled);
	if (bChanged || Inner->Judge.GetBegin() != Before)
	{
		UE_LOG(LogZoomies, Log, TEXT("Settings: the next flight begins with the look \"%s\"%s"), Look().Name, Inner->bCompiled ? TEXT(", since shaders were compiling in this one") : TEXT(""));
	}
	if (Inner->Judge.GetBegin() == Before) return;
	GConfig->SetInt(Section, TEXT("Version"), Version, GGameUserSettingsIni);
	GConfig->SetInt(Section, TEXT("Look"), Inner->Judge.GetBegin(), GGameUserSettingsIni);
	GConfig->Flush(false, GGameUserSettingsIni);
}

bool UZoomiesPace::IsPreparing() const
{
	// A few are always on their way. Pipelines are what Metal makes of the shaders.
	return ShadersLeft() > 50 || PipelineStateCache::NumActivePrecacheRequests() > 50;
}

double UZoomiesPace::GetGround() const
{
	return Inner ? Look().Ground : 1.0;
}

void UZoomiesPace::Depart()
{
	if (!Inner) return;
	StopComparing();
	StopRecording();
	Report();
	EndFlight();
	if (Inner->Flown > 10) ++Inner->Flights;
	Inner->bCompiled = false;
	Inner->bWonder = false;
	Inner->bDeparted = true;
	PaceLooks::Apply(Look(), false, true);
	// Unreal clears its memory about once a minute, and everything stands still for it. Now nobody sees it.
	GEngine->ForceGarbageCollection(true);
	Inner->Flown = Inner->Rested = 0;
	Inner->Quiet = 3;
	Inner->Told = Inner->Untold = 0;
}

void UZoomiesPace::Enter(bool bWonder)
{
	if (!Inner) return;
	Report();
	Inner->bWonder = bWonder;
	PaceLooks::Apply(Look(), bWonder, true);
	if (bWonder) PaceLooks::Set(TEXT("r.Shadow.DistanceScale"), 1);
	Inner->Judge.Forget();
	Inner->Quiet = Inner->Flown + 3;
}

void UZoomiesPace::Fly(double Height)
{
	if (!Inner) return;
	Inner->Height = Height;
	Inner->LastFlown = GFrameCounter;
}

void UZoomiesPace::Tick(float Seconds)
{
	Super::Tick(Seconds);
	if (!Inner) return;

	// All of these are about the frame before this one, except the graphics chip's, which come some frames late.
	FPaceFrame Frame;
	Frame.Whole = FApp::GetDeltaTime() * 1000;
	Frame.Game = FPlatformTime::ToMilliseconds(GGameThreadTime);
	Frame.Render = FPlatformTime::ToMilliseconds(GRenderThreadTime);
	Frame.Metal = FPlatformTime::ToMilliseconds(GRHIThreadTime);
	Frame.Graphics = FPlatformTime::ToMilliseconds(RHIGetGPUFrameCycles());

	const bool bFlying = Inner->LastFlown + 1 >= GFrameCounter && Inner->LastFlown > 0;
	if (!bFlying)
	{
		if (Inner->Seen.Count()) Report();
		StopRecording();
		Inner->Judge.Forget();
		Inner->Before = FZoomiesWork::Take();
		Inner->Collected = 0;
		if (Inner->bComparing) Inner->Compared.Add(Frame);
		Compare();
		return;
	}
	Inner->Rested = 0;
	if (Inner->bComparing) { StopComparing(); Inner->Quiet = Inner->Flown + 2; }

	if (!Inner->bWonder) PaceLooks::SetHeight(Look(), Inner->Height);
	// The fall is what counts. If shaders spoil its first seconds, the rest will do. The first flight has to be nothing but safe.
	if (Inner->Flown < 10 && Inner->Flights > 0) StartRecording();
	Inner->Flown += Frame.Whole / 1000;
	if (Inner->Flown > Inner->RecordedUntil) StopRecording();

	FMemory::Memmove(Inner->Graphics + 1, Inner->Graphics, sizeof(double) * 3);
	Inner->Graphics[0] = Frame.Graphics;
	ExplainFreeze(Frame.Whole, FMath::Max(FMath::Max(Inner->Graphics[0], Inner->Graphics[1]), FMath::Max(Inner->Graphics[2], Inner->Graphics[3])));

	const double Sharp = Sharpness();
	Inner->Resolution += Sharp;
	Inner->Seen.Add(Frame);
	if (Inner->Seen.Milliseconds() >= Line * 1000) Report();

	// While anything compiles, the frame rate says nothing about the settings.
	if (IsCompiling() || IsPreparing())
	{
		Inner->bCompiled = true;
		Inner->Quiet = FMath::Max(Inner->Quiet, Inner->Flown + Calm);
	}
	if (Inner->Flown < Inner->Quiet) { Inner->Judge.Forget(); return; }
	if (Inner->Judge.Fly(Frame, Sharp > Look().Least + 2))
	{
		PaceLooks::Apply(Look(), Inner->bWonder, false);
		Inner->Quiet = Inner->Flown + 2;
		UE_LOG(LogZoomies, Log, TEXT("Settings: going down to the look \"%s\", because of %s"), Look().Name, NameOf(Inner->Judge.GetReason()));
	}
}

void UZoomiesPace::Report()
{
	const FPaceFrames& Seen = Inner->Seen;
	if (Seen.Milliseconds() >= 2000)
	{
		FVector2D Screen = FVector2D::ZeroVector;
		if (const UGameViewportClient* View = GetWorld()->GetGameViewport()) View->GetViewportSize(Screen);
		const double Count = static_cast<double>(Seen.Count());
		double Most = 0;
		const EPacePart Busiest = Seen.Busiest(Most);
		const FPlatformMemoryStats Memory = FPlatformMemory::GetStats();
		// start.sh looks for "Smoothness: " and "Freeze: " and "Settings: " and "Compared: ".
		UE_LOG(LogZoomies, Log, TEXT("Smoothness: %.0f frames a second, slowest frame %.0f ms, window %.0f by %.0f, drawn at %.0f%%"),
			Count * 1000 / Seen.Milliseconds(), Seen.Slowest(), Screen.X, Screen.Y, Inner->Resolution / Count);
		UE_LOG(LogZoomies, Log, TEXT("Smoothness, milliseconds in the middle frame (slowest tenth): whole %.1f (%.1f), game %.1f (%.1f), drawing %.1f (%.1f), Metal %.1f (%.1f), graphics chip %.1f (%.1f). Most work: %s. %d of %d frames over 33 ms. Look %s, %s, %.0f m up, memory %.1f GB used and %.1f GB free, %d shaders to go"),
			Seen.Middle(&FPaceFrame::Whole), Seen.At(&FPaceFrame::Whole, .9), Seen.Middle(&FPaceFrame::Game), Seen.At(&FPaceFrame::Game, .9),
			Seen.Middle(&FPaceFrame::Render), Seen.At(&FPaceFrame::Render, .9), Seen.Middle(&FPaceFrame::Metal), Seen.At(&FPaceFrame::Metal, .9),
			Seen.Middle(&FPaceFrame::Graphics), Seen.At(&FPaceFrame::Graphics, .9), NameOf(Busiest), Seen.LongerThan(33.4), static_cast<int32>(Seen.Count()),
			Look().Name, Inner->bWonder ? TEXT("in a wonder") : TEXT("on Earth"), Inner->Height,
			static_cast<double>(Memory.UsedPhysical) / (1 << 30), static_cast<double>(Memory.AvailablePhysical) / (1 << 30), ShadersLeft());
	}
	if (Inner->Untold > 0) UE_LOG(LogZoomies, Log, TEXT("Freeze: and %d more"), Inner->Untold);
	Inner->Untold = 0;
	Inner->Seen.Clear();
	Inner->Resolution = 0;
}

/** Says what the game did in a long frame, as far as anyone gave it a name. */
void UZoomiesPace::ExplainFreeze(double Milliseconds, double Graphics)
{
	TArray<FZoomiesWork::FDone> Now = FZoomiesWork::Take();
	const uint32 Pipelines = PipelineStateCache::GetPSORuntimeCreationStats().TotalPSOCreations;
	const uint32 Made = Pipelines - Inner->Pipelines;
	Inner->Pipelines = Pipelines;
	if (Inner->Collected > 0) Now.Add({ TEXT("clearing memory"), Inner->Collected, 1 });
	Inner->Collected = 0;

	if (Milliseconds > Felt)
	{
		if (Inner->Told >= Freezes) ++Inner->Untold;
		else
		{
			++Inner->Told;
			// The work of the frame that was long is what was named before this tick or just before the last one.
			TArray<FZoomiesWork::FDone> Both = Inner->Before;
			Both.Append(Now);
			Both.Sort([](const FZoomiesWork::FDone& A, const FZoomiesWork::FDone& B) { return A.Milliseconds > B.Milliseconds; });
			FString Words;
			for (const FZoomiesWork::FDone& One : Both)
			{
				if (One.Milliseconds < 1 || Words.Len() > 160) break;
				Words += FString::Printf(TEXT("%s%s %.0f ms"), Words.IsEmpty() ? TEXT("") : TEXT(", "), One.Name, One.Milliseconds);
				if (One.Times > 1) Words += FString::Printf(TEXT(" in %d parts"), One.Times);
			}
			UE_LOG(LogZoomies, Log, TEXT("Freeze: %.0f ms (game %.0f, drawing %.0f, Metal %.0f, graphics chip %.0f), %.0f s after leaving, %.0f m up. Known work: %s. %u pipelines made late, %d shaders to go"),
				Milliseconds, FPlatformTime::ToMilliseconds(GGameThreadTime), FPlatformTime::ToMilliseconds(GRenderThreadTime), FPlatformTime::ToMilliseconds(GRHIThreadTime), Graphics,
				Inner->Flown, Inner->Height, Words.IsEmpty() ? TEXT("none") : *Words, Made, ShadersLeft());
		}
	}
	Inner->Before = MoveTemp(Now);
}

/**
 * Behind the menu nobody flies, and the last place still stands there. Once for each start of the game, a few settings
 * take turns for a second, so that the log can say what each of them costs on this computer.
 */
void UZoomiesPace::Compare()
{
	constexpr double Settle = .6, Slowly = 2, Sample = .8;
	Inner->Rested += FApp::GetDeltaTime();
	if (!bComparisons || !Inner->bDeparted || Inner->bWonder || Inner->Trial >= Trials().Num() || Inner->Flown < 5) return;
	if (!Inner->bComparing)
	{
		if (Inner->Rested < 3 || IsPreparing()) return;
		Inner->bComparing = Inner->bTrying = true;
		Inner->Trial = -1;
		Inner->Usual = 0;
		Inner->Since = Inner->Rested;
		// As fast as it can and always equally sharp, or a chip with time to spare slows itself down and proves nothing.
		PaceLooks::Set(TEXT("t.MaxFPS"), 0);
		PaceLooks::Set(TEXT("r.DynamicRes.TestScreenPercentage"), Look().Most);
	}
	const FTrial* const Now = Inner->Trial >= 0 ? &Trials()[Inner->Trial] : nullptr;
	const double Ready = Inner->Since + (Now && Now->bSlow ? Slowly : Settle);
	if (IsPreparing()) Inner->Since = Inner->Rested;
	if (Inner->Rested < Ready) { Inner->Compared.Clear(); return; }
	if (Inner->Rested < Ready + Sample || Inner->Compared.Count() < 10) return;

	const FPaceFrames& Seen = Inner->Compared;
	const double Graphics = Seen.Middle(&FPaceFrame::Graphics);
	if (!Now) Inner->Usual = Graphics;
	UE_LOG(LogZoomies, Log, TEXT("Compared: %s: graphics chip %.1f ms (%+.1f), drawing %.1f, Metal %.1f, game %.1f, whole frame %.1f"), Now ? Now->Name : TEXT("as it flies"),
		Graphics, Graphics - Inner->Usual, Seen.Middle(&FPaceFrame::Render), Seen.Middle(&FPaceFrame::Metal), Seen.Middle(&FPaceFrame::Game), Seen.Middle(&FPaceFrame::Whole));

	const auto Back = [this, Now]
	{
		if (!Now) return;
		for (const TPair<const TCHAR*, float>& One : Now->Settings)
		{
			if (FCString::Strncmp(One.Key, TEXT("ShowFlag."), 9) == 0) PaceLooks::Set(One.Key, 2);
			else if (FCString::Strcmp(One.Key, TEXT("r.ShadowQuality")) == 0) PaceLooks::Set(One.Key, 5);
		}
		PaceLooks::Apply(Look(), false, true);
	};
	Back();
	if (++Inner->Trial >= Trials().Num()) { StopComparing(); return; }
	for (const TPair<const TCHAR*, float>& One : Trials()[Inner->Trial].Settings) PaceLooks::Set(One.Key, One.Value);
	Inner->Since = Inner->Rested;
	Inner->Compared.Clear();
}

void UZoomiesPace::StopComparing()
{
	if (!Inner->bComparing) return;
	Inner->bComparing = Inner->bTrying = false;
	PaceLooks::Set(TEXT("ShowFlag.InstancedStaticMeshes"), 2);
	PaceLooks::Set(TEXT("r.ShadowQuality"), 5);
	PaceLooks::Apply(Look(), Inner->bWonder, true);
	PaceLooks::Set(TEXT("r.DynamicRes.TestScreenPercentage"), 0);
	PaceLooks::Set(TEXT("t.MaxFPS"), 60);
	Inner->Compared.Clear();
}

/** Unreal's own record of a flight, a row for each frame and a column for each part of the work. start.sh sums it up. */
void UZoomiesPace::StartRecording()
{
#if CSV_PROFILER
	if (Inner->bRecording || Inner->Recorded >= Recordings || IsPreparing() || FCsvProfiler::Get()->IsCapturing()) return;
	Inner->bRecording = true;
	++Inner->Recorded;
	Inner->RecordedUntil = Inner->Flown + Recording;
	PaceLooks::Set(TEXT("r.GPUCsvStatsEnabled"), 1);
	FCsvProfiler::Get()->BeginCapture(-1, FPaths::ProfilingDir() / TEXT("Flights"), FString::Printf(TEXT("flight-%d.csv"), Inner->Recorded));
#endif
}

void UZoomiesPace::StopRecording()
{
#if CSV_PROFILER
	if (!Inner->bRecording) return;
	Inner->bRecording = false;
	FCsvProfiler::Get()->EndCapture();
	PaceLooks::Set(TEXT("r.GPUCsvStatsEnabled"), 0);
#endif
}

#undef LOCTEXT_NAMESPACE
