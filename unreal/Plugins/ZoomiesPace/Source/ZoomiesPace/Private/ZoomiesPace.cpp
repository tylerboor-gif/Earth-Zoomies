#include "ZoomiesPace.h"

#include "AssetCompilingManager.h"
#include "DynamicResolutionState.h"
#include "Engine/Engine.h"
#include "Engine/GameViewportClient.h"
#include "Engine/World.h"
#include "GameFramework/PlayerController.h"
#include "HAL/IConsoleManager.h"
#include "HAL/PlatformMemory.h"
#include "Misc/App.h"
#include "Misc/CommandLine.h"
#include "Misc/Parse.h"
#include "Misc/ConfigCacheIni.h"
#include "Misc/Paths.h"
#include "../Core/Pace.h"
#include "PaceLooks.h"
#include "PaceMemory.h"
#include "PipelineStateCache.h"
#include "ProfilingDebugging/CsvProfiler.h"
#include "RenderTimer.h"
#include "RHI.h"
#include "ShaderCompiler.h"
#include "Styling/CoreStyle.h"
#include "UObject/UObjectGlobals.h"
#include "Widgets/Text/STextBlock.h"
#include "ZoomiesCoreLog.h"
#include "ZoomiesStage.h"
#include "ZoomiesWork.h"

#define LOCTEXT_NAMESPACE "ZoomiesPace"

using namespace ZoomiesPace;

namespace
{
	const TCHAR* const Section = TEXT("ZoomiesPace");
	/** Raise it when the looks change, so that every computer begins anew. */
	constexpr int32 Version = 2;
	/** Milliseconds. A frame longer than this is felt. */
	constexpr double Felt = 50;
	/** Seconds for one line in the log, and for one recording. */
	constexpr double Line = 10, Recording = 40;
	constexpr int32 Recordings = 4, Freezes = 40;
	/** Seconds without any compiling before the frame rate says something about the settings again. */
	constexpr double Calm = 10;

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

	/** The look for each wish but the first. */
	int32 LookFor(EZoomiesPicture Wish)
	{
		switch (Wish)
		{
		case EZoomiesPicture::Smooth: return 3;
		case EZoomiesPicture::Sharp: return 0;
		default: return PaceLooks::First;
		}
	}

	/** Something else to try behind the menu, to learn what it costs on this computer. bSlow: Unreal has to rebuild things for it. */
	struct FTrial { const TCHAR* Name; TArray<TPair<const TCHAR*, float>> Settings; bool bSlow; };
	/** bFinished: where Lumen and virtual shadow maps are on, the question is what they cost, and not what they would. */
	TArray<FTrial> Trials(bool bFinished)
	{
		TArray<FTrial> All =
		{
			{ TEXT("half as wide"), { { TEXT("r.DynamicRes.TestScreenPercentage"), 50.f } }, false },
			{ TEXT("best smoothing"), { { TEXT("r.TSR.History.ScreenPercentage"), 200.f }, { TEXT("r.TSR.History.UpdateQuality"), 3.f } }, false },
			{ TEXT("smoothing without its extras"), { { TEXT("r.TSR.ShadingRejection.Flickering"), 0.f }, { TEXT("r.TSR.ReprojectionField"), 0.f } }, false },
			{ TEXT("Unreal's older smoothing"), { { TEXT("r.AntiAliasingMethod"), 2.f } }, false },
			{ TEXT("no shadows from the sun"), { { TEXT("r.ShadowQuality"), 0.f } }, false },
			{ TEXT("no fine shade where things touch"), { { TEXT("r.ContactShadows"), 0.f } }, false },
			{ TEXT("no trees, cars or street things"), { { TEXT("ShowFlag.InstancedStaticMeshes"), 0.f } }, false },
		};
		if (PaceLooks::HasSky()) All.Append(
		{
			{ TEXT("without clouds and shafts of light"), { { PaceLooks::Sky, 0.f } }, false },
			{ TEXT("the richest sky"), { { PaceLooks::Sky, 3.f } }, false },
		});
		if (bFinished) All.Append(
		{
			{ TEXT("Nanite coarser by half"), { { TEXT("r.Nanite.MaxPixelsPerEdge"), 2.f } }, false },
			{ TEXT("without Lumen"), { { TEXT("r.Lumen.DiffuseIndirect.Allow"), 0.f }, { TEXT("r.Lumen.Reflections.Allow"), 0.f } }, true },
			{ TEXT("with a simpler Lumen"), { { TEXT("r.Lumen.FinalGatherMethod"), 0.f } }, true },
			{ TEXT("with ordinary shadow maps"), { { TEXT("r.Shadow.Virtual.Enable"), 0.f } }, true },
		});
		else All.Append(
		{
			{ TEXT("trees lighter by half"), { { TEXT("foliage.LODDistanceScale"), .4f } }, true },
			{ TEXT("with Lumen"), { { TEXT("r.Lumen.DiffuseIndirect.Allow"), 1.f }, { TEXT("r.Lumen.Reflections.Allow"), 1.f } }, true },
			{ TEXT("with virtual shadow maps"), { { TEXT("r.Shadow.Virtual.Enable"), 1.f } }, true },
		});
		return All;
	}
}

struct FZoomiesPaceInner
{
	FPaceJudge Judge{ PaceLooks::All().Num() };
	bool bWonder = false;
	/** Claims whose land is made of finished models, and whether he set off for one of them. */
	TSet<FName> Finished;
	bool bFinished = false;
	bool bDeparted = false;

	EZoomiesPicture Wish = EZoomiesPicture::Automatic;
	FVector2D Window = FVector2D::ZeroVector;
	/** The least of the window's width that may be drawn, in percent. */
	double Least = 0;

	double Height = 0;
	uint64 LastFlown = 0;
	/** Seconds since the last departure, flying. */
	double Flown = 0;
	/** No judging before this, in Flown: the first moments belong to loading. */
	double Quiet = 0;
	/** Something compiled during this flight, so it says little about this computer. */
	bool bCompiled = false;

	FPaceFrames Seen;
	double Resolution = 0;
	double Graphics[4] = {};
	int32 Told = 0, Untold = 0;

	TArray<FZoomiesWork::FDone> Before;
	uint32 Pipelines = 0;
	double CollectingSince = 0, Collected = 0;
	/** When memory was cleared last, and for how long the camera has not moved. Seconds. */
	double Tidied = 0, Still = 0;
	FVector Eye = FVector::ZeroVector;
	FRotator Look = FRotator::ZeroRotator;
	FDelegateHandle CollectBegins, CollectEnds, TicksBegin, TicksEnd;
	/** Everything in the world that moves by itself, except what has a name of its own. */
	TUniquePtr<FZoomiesWork> Ticks;

	int32 Recorded = 0;
	bool bRecording = false;
	/** In Flown. */
	double RecordedUntil = 0;

	TArray<FTrial> Trials;
	/** The one that runs. -1: the picture as it is, before the first. */
	int32 Trial = -1;
	bool bComparing = false, bListed = false;
	/** What the trial has changed, as it was before. */
	TArray<TPair<const TCHAR*, float>> Changed;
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
	int32 Wish = 0;
	GConfig->GetInt(Section, TEXT("Wish"), Wish, GGameUserSettingsIni);
	if (Wish > 0 && Wish <= static_cast<int32>(EZoomiesPicture::Sharp)) Inner->Wish = static_cast<EZoomiesPicture>(Wish);
	Hold();

	PaceLooks::Prepare();
	Show(true);
	UE_LOG(LogZoomies, Log, TEXT("Settings: beginning with the look \"%s\"%s"), Look().Name, Inner->Judge.IsHeld() ? TEXT(", as the player wishes") : TEXT(""));

	const TWeakPtr<FZoomiesPaceInner> Weak = Inner;
	Inner->CollectBegins = FCoreUObjectDelegates::GetPreGarbageCollectDelegate().AddLambda([Weak]
	{
		if (const TSharedPtr<FZoomiesPaceInner> Mine = Weak.Pin()) Mine->CollectingSince = FPlatformTime::Seconds();
	});
	Inner->CollectEnds = FCoreUObjectDelegates::GetPostGarbageCollect().AddLambda([Weak]
	{
		const TSharedPtr<FZoomiesPaceInner> Mine = Weak.Pin();
		if (!Mine) return;
		Mine->Tidied = FPlatformTime::Seconds();
		Mine->Collected += (Mine->Tidied - Mine->CollectingSince) * 1000;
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
			return Mine->bComparing ? LOCTEXT("Trying", "Testing what this Mac can draw") : FText::GetEmpty();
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

void UZoomiesPace::AddFinished(FName Claim)
{
	if (Inner) Inner->Finished.Add(Claim);
}

bool UZoomiesPace::IsFinished() const
{
	return Inner->bWonder || Inner->bFinished;
}

void UZoomiesPace::Hold()
{
	if (Inner->Wish == EZoomiesPicture::Automatic) Inner->Judge.Release();
	else Inner->Judge.Hold(LookFor(Inner->Wish));
}

void UZoomiesPace::SetWish(EZoomiesPicture Wish)
{
	if (!Inner || Inner->Wish == Wish) return;
	StopComparing();
	Inner->Wish = Wish;
	Hold();
	Show(true);
	Inner->Quiet = Inner->Flown + 3;
	UE_LOG(LogZoomies, Log, TEXT("Settings: the player wishes %s, so the look is \"%s\""), *UEnum::GetValueAsString(Wish), Look().Name);
	GConfig->SetInt(Section, TEXT("Wish"), static_cast<int32>(Wish), GGameUserSettingsIni);
	GConfig->Flush(false, GGameUserSettingsIni);
}

EZoomiesPicture UZoomiesPace::GetWish() const
{
	return Inner ? Inner->Wish : EZoomiesPicture::Automatic;
}

FText UZoomiesPace::GetLook() const
{
	return Inner ? FText::FromString(Look().Name) : FText::GetEmpty();
}

/** Makes the picture what the look says. bAll: also what stops everything for a moment. */
void UZoomiesPace::Show(bool bAll)
{
	PaceLooks::Apply(Look(), IsFinished(), bAll);
	if (IsFinished()) PaceLooks::Set(TEXT("r.Shadow.DistanceScale"), 1);
	Inner->Least = 0;
	FitWindow();
}

/** The player can drag the window to another size at any time, or fill the screen with three times the pixels. */
void UZoomiesPace::FitWindow()
{
	FVector2D Now = FVector2D::ZeroVector;
	if (const UGameViewportClient* View = GetWorld()->GetGameViewport()) View->GetViewportSize(Now);
	if (Now == Inner->Window && Inner->Least > 0) return;
	// The first frames at a new size say nothing about the look: everything they draw into is made anew.
	Inner->Quiet = FMath::Max(Inner->Quiet, Inner->Flown + 2);
	Inner->Window = Now;
	Inner->Least = PaceLooks::SetWindow(Look(), Now.X, Now.Y, Inner->Wish == EZoomiesPicture::Sharp);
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
	Inner->bCompiled = false;
	Inner->bWonder = false;
	Inner->bDeparted = true;
	const UZoomiesStage* const Stage = UZoomiesStage::Get(this);
	const FZoomiesClaim* const Claim = Stage ? Stage->FindClaim(Stage->GetTrip().Lon, Stage->GetTrip().Lat) : nullptr;
	Inner->bFinished = Claim && Inner->Finished.Contains(Claim->Id);
	Show(true);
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
	Show(true);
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
	FitWindow();
	Tidy(Seconds);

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

	if (!IsFinished()) PaceLooks::SetHeight(Look(), Inner->Height);
	// The fall is what counts. If shaders spoil its first seconds, the rest will do.
	if (Inner->Flown < 10) StartRecording();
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
	if (Inner->Judge.Fly(Frame, Sharp > Inner->Least + 2))
	{
		Show(false);
		Inner->Quiet = Inner->Flown + 2;
		UE_LOG(LogZoomies, Log, TEXT("Settings: going down to the look \"%s\", because of %s"), Look().Name, NameOf(Inner->Judge.GetReason()));
	}
}

/** Unreal clears its memory about once a minute, and on a Mac everything stands still for a tenth of a second then. */
void UZoomiesPace::Tidy(double Seconds)
{
	FVector Eye = Inner->Eye;
	FRotator Look = Inner->Look;
	if (const APlayerController* Player = GetWorld()->GetFirstPlayerController()) Player->GetPlayerViewPoint(Eye, Look);
	const bool bStill = Eye.Equals(Inner->Eye, 1) && Look.Equals(Inner->Look, .02);
	Inner->Eye = Eye;
	Inner->Look = Look;
	Inner->Still = bStill ? Inner->Still + Seconds : 0;
	if (!Inner->bComparing && IsTimeToTidy(FPlatformTime::Seconds() - Inner->Tidied, Inner->Still > 1.5)) GEngine->ForceGarbageCollection(false);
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
		UE_LOG(LogZoomies, Log, TEXT("Smoothness, milliseconds in the middle frame (slowest tenth): whole %.1f (%.1f), game %.1f (%.1f), drawing %.1f (%.1f), Metal %.1f (%.1f), graphics chip %.1f (%.1f). Most work: %s. %d of %d frames over 33 ms. Look %s, %s, %.0f m up, memory %.1f GB used, %.1f GB by its helpers and %.1f GB free, %d shaders to go"),
			Seen.Middle(&FPaceFrame::Whole), Seen.At(&FPaceFrame::Whole, .9), Seen.Middle(&FPaceFrame::Game), Seen.At(&FPaceFrame::Game, .9),
			Seen.Middle(&FPaceFrame::Render), Seen.At(&FPaceFrame::Render, .9), Seen.Middle(&FPaceFrame::Metal), Seen.At(&FPaceFrame::Metal, .9),
			Seen.Middle(&FPaceFrame::Graphics), Seen.At(&FPaceFrame::Graphics, .9), NameOf(Busiest), Seen.LongerThan(33.4), static_cast<int32>(Seen.Count()),
			Look().Name, Inner->bWonder ? TEXT("in a wonder") : Inner->bFinished ? TEXT("on finished ground") : TEXT("on Earth"), Inner->Height,
			static_cast<double>(Memory.UsedPhysical) / (1 << 30), PaceMemory::Helpers(), static_cast<double>(Memory.AvailablePhysical) / (1 << 30), ShadersLeft());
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

bool UZoomiesPace::Measure()
{
	if (!Inner || Inner->bComparing || !Inner->bDeparted || Inner->Rested <= 0 || IsPreparing()) return false;
	Inner->bComparing = true;
	Inner->Trials = Trials(IsFinished());
	Inner->Trial = -1;
	Inner->Usual = 0;
	Inner->Since = Inner->Rested;
	Inner->Compared.Clear();
	// As fast as it can and always equally sharp, or a chip with time to spare slows itself down and proves nothing.
	PaceLooks::Set(TEXT("t.MaxFPS"), 0);
	PaceLooks::Set(TEXT("r.DynamicRes.TestScreenPercentage"), 100);
	return true;
}

float UZoomiesPace::GetMeasured() const
{
	return Inner && Inner->bComparing ? static_cast<float>(Inner->Trial + 1) / static_cast<float>(Inner->Trials.Num() + 2) : -1.f;
}

/** Behind the menu nobody flies, and the last place still stands there. A few settings take turns for a second each. */
void UZoomiesPace::Compare()
{
	constexpr double Settle = .8, Slowly = 2.5, Sample = 1;
	Inner->Rested += FApp::GetDeltaTime();
	if (!Inner->bComparing) return;
	if (Inner->Trial >= Inner->Trials.Num()) { ListWork(Settle); return; }
	const FTrial* const Now = Inner->Trial >= 0 ? &Inner->Trials[Inner->Trial] : nullptr;
	const double Ready = Inner->Since + (Now && Now->bSlow ? Slowly : Settle);
	// Shaders for a setting that was never used here. Not for ever: some never arrive.
	if (IsPreparing() && Inner->Rested < Inner->Since + 20) { Inner->Compared.Clear(); return; }
	if (Inner->Rested < Ready) { Inner->Compared.Clear(); return; }
	if (Inner->Compared.Milliseconds() < Sample * 1000 || Inner->Compared.Count() < 10) return;

	const FPaceFrames& Seen = Inner->Compared;
	const double Graphics = Seen.Middle(&FPaceFrame::Graphics);
	if (!Now) Inner->Usual = Graphics;
	UE_LOG(LogZoomies, Log, TEXT("Compared: %s: graphics chip %.1f ms (%+.1f), drawing %.1f, Metal %.1f, game %.1f, whole frame %.1f"), Now ? Now->Name : TEXT("as it flies, every pixel"),
		Graphics, Graphics - Inner->Usual, Seen.Middle(&FPaceFrame::Render), Seen.Middle(&FPaceFrame::Metal), Seen.Middle(&FPaceFrame::Game), Seen.Middle(&FPaceFrame::Whole));

	PutBack();
	Inner->Since = Inner->Rested;
	Inner->Compared.Clear();
	if (++Inner->Trial >= Inner->Trials.Num()) return;
	for (const TPair<const TCHAR*, float>& One : Inner->Trials[Inner->Trial].Settings)
	{
		// With the priority it has: otherwise the looks could never change it again.
		IConsoleVariable* const Variable = IConsoleManager::Get().FindConsoleVariable(One.Key);
		if (!Variable) continue;
		Inner->Changed.Emplace(One.Key, Variable->GetFloat());
		Variable->SetWithCurrentPriority(One.Value);
	}
}

/**
 * Last of all, Unreal's own list of what the graphics chip did in one frame, into the log. Its window would cover the game.
 * On a Mac it leaves compute work without a name unless each piece is timed alone, which slows the frame down: so only here.
 */
void UZoomiesPace::ListWork(double Settle)
{
	const auto Time = [](int32 Each)
	{
		PaceLooks::Set(TEXT("rhi.Metal.SampleComputeEncoderTimings"), Each);
		PaceLooks::Set(TEXT("rhi.Metal.SampleBlitEncoderTimings"), Each);
	};
	const double Waited = Inner->Rested - Inner->Since;
	if (!Inner->bListed)
	{
		Time(1);
		if (Waited < Settle) return;
		Inner->bListed = true;
		PaceLooks::Set(TEXT("r.ProfileGPU.ShowUI"), 0);
		PaceLooks::Set(TEXT("r.ProfileGPU.UnicodeOutput"), 0);
		PaceLooks::Set(TEXT("r.ProfileGPU.ThresholdPercent"), .5f);
		GEngine->Exec(GetWorld(), TEXT("ProfileGPU"));
	}
	if (Waited < Settle * 2) return;
	StopComparing();
}

void UZoomiesPace::PutBack()
{
	for (const TPair<const TCHAR*, float>& One : Inner->Changed) IConsoleManager::Get().FindConsoleVariable(One.Key)->SetWithCurrentPriority(One.Value);
	Inner->Changed.Reset();
}

void UZoomiesPace::StopComparing()
{
	if (!Inner->bComparing) return;
	Inner->bComparing = Inner->bListed = false;
	PutBack();
	PaceLooks::Set(TEXT("rhi.Metal.SampleComputeEncoderTimings"), 0);
	PaceLooks::Set(TEXT("rhi.Metal.SampleBlitEncoderTimings"), 0);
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
