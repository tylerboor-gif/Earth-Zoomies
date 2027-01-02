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
#include "PacePipelines.h"
#include "PaceRecord.h"
#include "PipelineStateCache.h"
#include "ProfilingDebugging/CsvProfiler.h"
#include "RenderTargetPool.h"
#include "RenderTimer.h"
#include "RenderingThread.h"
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
	constexpr int32 Version = 3;
	/** Milliseconds. A frame longer than this is felt. */
	constexpr double Felt = 50;
	/** Seconds for one line in the log, and for one recording. */
	constexpr double Line = 10, Recording = 40;
	constexpr int32 Recordings = 4, Freezes = 40, FreezesOnTheWay = 15;
	/** Seconds without any compiling before the frame rate says something about the settings again. */
	constexpr double Calm = 10;
	/** How many frames of the world are drawn where nobody sees them, and for how many seconds at most the welcome screen waits for shaders before that. */
	constexpr int32 Hidden = 12;
	constexpr double Patience = 60;
	/** Seconds at most that a trip waits in space for pipelines. Whatever is missing then costs a short stop later, and a long wait costs more. */
	constexpr double LongestWait = 20;
	/** Seconds of flying until what was drawn with is written down for the next start, and then again: not every game ends in peace. */
	constexpr double FirstWrite = 45, WriteEvery = 60;
	/** Where the materials are that every flight needs, in the order in which he meets them. The test area's come before these. */
	const TCHAR* const Everywhere[] = { TEXT("ZoomiesSky"), TEXT("ZoomiesTerrain"), TEXT("ZoomiesFlyer"), TEXT("ZoomiesWorld"), TEXT("ZoomiesLaser"), TEXT("ZoomiesFlight"), TEXT("ZoomiesQuest"), TEXT("ZoomiesWonders") };
	const TCHAR* const TestArea = TEXT("ZoomiesShowcase");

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

	/** Where the settings file keeps the look that flights begin with. */
	const TCHAR* KeyOf(bool bFinished) { return bFinished ? TEXT("LookFinished") : TEXT("Look"); }

	int32 ShadersLeft()
	{
#if WITH_EDITOR
		return GShaderCompilingManager ? GShaderCompilingManager->GetNumRemainingJobs() + GShaderCompilingManager->GetNumPendingJobs() : 0;
#else
		return 0;
#endif
	}

	double GigabytesUsed() { return static_cast<double>(FPlatformMemory::GetStats().UsedPhysical) / (1 << 30); }

	/** Those that took long enough to be seen. */
	uint32 SlowOnes(const FPSORuntimeCreationStats& Of) { return Of.ComputePSOHitches + Of.GraphicsPSOHitches; }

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

/** What is made ahead behind the welcome screen, in this order. Late: what he didn't wait for. */
enum class EAhead : uint8 { Begin, Finished, FinishedDrawn, Earth, EarthDrawn, Late, Done };

struct FZoomiesPaceInner
{
	/** Finished land has Lumen and virtual shadows and costs twice as much, so it has a judge of its own. */
	FPaceJudge Judges[2] = { FPaceJudge(PaceLooks::All().Num()), FPaceJudge(PaceLooks::All().Num()) };
	FPaceJudge& Judge() { return Judges[bWonder || bFinished]; }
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
	/** Something compiled during this flight, so it says little about this computer. Until when that still matters, in Flown. */
	bool bCompiled = false;
	double Busy = 0;

	TUniquePtr<FPacePipelines> Ahead;
	TUniquePtr<FPaceRecord> Record;
	EAhead Step = EAhead::Begin;
	/** Frames of the hidden picture that are still to draw. Seconds of waiting in this step, and in all. */
	int32 Undrawn = 0;
	double Waited = 0, AheadFor = 0;
	/** The materials have to be asked once more. */
	bool bAgain = false;
	/** Whether the test area's materials were asked for, and for which settings everything was asked: ordinary land's, and finished land's. */
	bool bTestArea = false, bAsked[2] = { false, false };
	/** What it was made of when the hidden pictures began, and when he left for the last place. */
	FPSORuntimeCreationStats HiddenSince, WaySince;
	uint32 InHiding = 0;
	/** Some shaders of what the game draws with were not there yet when the rest was done. */
	bool bAbsent = false;
	/** The frames of the trip to this place, and its seconds. */
	FPaceFrames Way;
	double Travelled = 0;
	/** Gigabytes in use before anything was made ahead. */
	double Used = 0;
	/** In Flown. */
	double WriteAt = FirstWrite;

	FPaceFrames Seen;
	double Resolution = 0;
	double Graphics[4] = {};
	int32 Told = 0, Untold = 0;

	TArray<FZoomiesWork::FDone> Before;
	FPSORuntimeCreationStats Pipelines;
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
	return PaceLooks::All()[Inner->Judge().GetStep()];
}

void UZoomiesPace::OnWorldBeginPlay(UWorld& World)
{
	Super::OnWorldBeginPlay(World);
	Inner = MakeShared<FZoomiesPaceInner>();

	int32 Known = 0;
	GConfig->GetInt(Section, TEXT("Version"), Known, GGameUserSettingsIni);
	for (const bool bOnFinished : { false, true })
	{
		const int32 First = bOnFinished ? PaceLooks::FirstFinished : PaceLooks::First;
		int32 Step = First;
		if (Known == Version) GConfig->GetInt(Section, KeyOf(bOnFinished), Step, GGameUserSettingsIni);
		Inner->Judges[bOnFinished].Remember(Step, First);
	}
	int32 Wish = 0;
	GConfig->GetInt(Section, TEXT("Wish"), Wish, GGameUserSettingsIni);
	if (Wish > 0 && Wish <= static_cast<int32>(EZoomiesPicture::Sharp)) Inner->Wish = static_cast<EZoomiesPicture>(Wish);
	Hold();

	PaceLooks::Prepare();
	Show(true);
	UE_LOG(LogZoomies, Log, TEXT("Settings: beginning with the look \"%s\"%s"), Look().Name, Inner->Judge().IsHeld() ? TEXT(", as the player wishes") : TEXT(""));

	// Metal's recipes for shaders. Nothing is drawn without a graphics chip, as in some tests.
	if (!FParse::Param(FCommandLine::Get(), TEXT("NoPipelines")) && !GUsingNullRHI)
	{
		Inner->Ahead = FPacePipelines::Create(*GetWorld());
		if (Inner->Ahead) Inner->Record = MakeUnique<FPaceRecord>();
	}
	// The log names each one that the picture had to wait for after all, and what it was for.
	GEngine->Exec(&World, TEXT("log LogPSOHitching Verbose"));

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
		if (Inner->Record) Inner->Record->Finish(Inner->Ahead->GetNames());
		Inner->Ahead.Reset();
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
	FPaceJudge& Judge = Inner->Judge();
	const int32 Before = Judge.GetBegin();
	const bool bChanged = Judge.GetStep() != Before;
	Judge.Rest(!Inner->bCompiled);
	if (bChanged || Judge.GetBegin() != Before)
	{
		UE_LOG(LogZoomies, Log, TEXT("Settings: the next flight %s begins with the look \"%s\"%s"), IsFinished() ? TEXT("over finished land") : TEXT("over ordinary land"), Look().Name, Inner->bCompiled ? TEXT(", though shaders were compiling in this one") : TEXT(""));
	}
	if (Inner->Ahead && Inner->Flown > 10) Inner->Ahead->Remember();
	if (Judge.GetBegin() == Before) return;
	GConfig->SetInt(Section, TEXT("Version"), Version, GGameUserSettingsIni);
	for (const bool bOnFinished : { false, true }) GConfig->SetInt(Section, KeyOf(bOnFinished), Inner->Judges[bOnFinished].GetBegin(), GGameUserSettingsIni);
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
	for (FPaceJudge& Judge : Inner->Judges)
	{
		if (Inner->Wish == EZoomiesPicture::Automatic) Judge.Release();
		else Judge.Hold(LookFor(Inner->Wish));
	}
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
	return ShadersLeft() > 50 || PipelineStateCache::NumActivePrecacheRequests() > 50 || (Inner && Inner->Ahead && Inner->Travelled < LongestWait && Inner->Ahead->GetLeft() > 4);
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
	if (Inner->Ahead && !Inner->bFinished) { Inner->Ahead->LetGo(); Inner->bTestArea = false; }
	// Unreal clears its memory about once a minute, and everything stands still for it. Now nobody sees it.
	GEngine->ForceGarbageCollection(true);
	Inner->Flown = Inner->Rested = 0;
	Inner->Quiet = 3;
	Inner->Busy = 0;
	Inner->Told = Inner->Untold = 0;
	Inner->Way.Clear();
	Inner->Travelled = 0;
	Inner->WaySince = PipelineStateCache::GetPSORuntimeCreationStats();
	Inner->WriteAt = FirstWrite;
}

void UZoomiesPace::Enter(bool bWonder)
{
	if (!Inner) return;
	Report();
	Inner->bWonder = bWonder;
	Show(true);
	Inner->Judge().Forget();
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
	WarmUp(Seconds);
	// A thousandth of a second in each frame, for a second or so, each time before the list is written.
	if (Inner->Record) Inner->Record->Tick(.001);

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
		Inner->Judge().Forget();
		const UZoomiesStage* const Stage = UZoomiesStage::Get(this);
		const bool bOnTheWay = Stage && Stage->GetStage() == EZoomiesStage::Travel;
		if (bOnTheWay) { Inner->Way.Add(Frame); Inner->Travelled += Frame.Whole / 1000; }
		ExplainFreeze(Frame.Whole, Frame.Graphics, bOnTheWay);
		if (Inner->bComparing) Inner->Compared.Add(Frame);
		Compare();
		return;
	}
	Inner->Rested = 0;
	if (Inner->Way.Count()) ReportWay();
	if (Inner->bComparing) { StopComparing(); Inner->Quiet = Inner->Flown + 2; }

	if (!IsFinished()) PaceLooks::SetHeight(Look(), Inner->Height);
	// The fall is what counts. If shaders spoil its first seconds, the rest will do.
	if (Inner->Flown < 10) StartRecording();
	Inner->Flown += Frame.Whole / 1000;
	if (Inner->Flown > Inner->RecordedUntil) StopRecording();

	FMemory::Memmove(Inner->Graphics + 1, Inner->Graphics, sizeof(double) * 3);
	Inner->Graphics[0] = Frame.Graphics;
	ExplainFreeze(Frame.Whole, FMath::Max(FMath::Max(Inner->Graphics[0], Inner->Graphics[1]), FMath::Max(Inner->Graphics[2], Inner->Graphics[3])), false);

	const double Sharp = Sharpness();
	Inner->Resolution += Sharp;
	Inner->Seen.Add(Frame);
	if (Inner->Seen.Milliseconds() >= Line * 1000) Report();

	// While anything compiles, the computer's own threads say nothing about the settings. The graphics chip does.
	if (IsCompiling() || IsPreparing())
	{
		Inner->bCompiled = true;
		Inner->Busy = Inner->Flown + Calm;
	}
	if (Inner->Ahead && Inner->Flown > Inner->WriteAt) { Inner->WriteAt = Inner->Flown + WriteEvery; Inner->Ahead->Remember(); Inner->Record->Save(Inner->Ahead->GetNames()); }
	if (Inner->Flown < Inner->Quiet) { Inner->Judge().Forget(); return; }
	if (Inner->Judge().Fly(Frame, Sharp > Inner->Least + 2, Inner->Flown < Inner->Busy))
	{
		Show(false);
		Inner->Quiet = Inner->Flown + 2;
		UE_LOG(LogZoomies, Log, TEXT("Settings: going down to the look \"%s\", because of %s"), Look().Name, NameOf(Inner->Judge().GetReason()));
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

/** The trip that has just ended: what he saw while the place was being made ready. */
void UZoomiesPace::ReportWay()
{
	const FPSORuntimeCreationStats Now = PipelineStateCache::GetPSORuntimeCreationStats();
	const FPaceFrames& Way = Inner->Way;
	UE_LOG(LogZoomies, Log, TEXT("Smoothness on the way here: %.1f s with %d frames, %d of them over 50 ms and %d over 200 ms, the slowest %.0f ms. %u new pipelines, %u of them slow"),
		Way.Milliseconds() / 1000, static_cast<int32>(Way.Count()), Way.LongerThan(Felt), Way.LongerThan(200), Way.Slowest(), Now.TotalPSOCreations - Inner->WaySince.TotalPSOCreations, SlowOnes(Now) - SlowOnes(Inner->WaySince));
	Inner->Way.Clear();
	Inner->Told = Inner->Untold = 0;
}

/** Says what the game did in a long frame, as far as anyone gave it a name. bOnTheWay: he is on a trip, and flies only when that is over. */
void UZoomiesPace::ExplainFreeze(double Milliseconds, double Graphics, bool bOnTheWay)
{
	TArray<FZoomiesWork::FDone> Now = FZoomiesWork::Take();
	const FPSORuntimeCreationStats Pipelines = PipelineStateCache::GetPSORuntimeCreationStats();
	const uint32 Made = Pipelines.TotalPSOCreations - Inner->Pipelines.TotalPSOCreations, Slow = SlowOnes(Pipelines) - SlowOnes(Inner->Pipelines);
	Inner->Pipelines = Pipelines;
	if (Inner->Collected > 0) Now.Add({ TEXT("clearing memory"), Inner->Collected, 1 });
	Inner->Collected = 0;

	const bool bFlies = Inner->LastFlown + 1 >= GFrameCounter && Inner->LastFlown > 0;
	if (Milliseconds > Felt && (bFlies || bOnTheWay))
	{
		if (Inner->Told >= (bOnTheWay ? FreezesOnTheWay : Freezes)) ++Inner->Untold;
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
			const FString When = bOnTheWay ? FString::Printf(TEXT("%.0f s into the trip"), Inner->Way.Milliseconds() / 1000) : FString::Printf(TEXT("%.0f s after leaving, %.0f m up"), Inner->Flown, Inner->Height);
			UE_LOG(LogZoomies, Log, TEXT("Freeze: %.0f ms (game %.0f, drawing %.0f, Metal %.0f, graphics chip %.0f), %s. Known work: %s. %u new pipelines, %u of them slow, %d shaders to go"),
				Milliseconds, FPlatformTime::ToMilliseconds(GGameThreadTime), FPlatformTime::ToMilliseconds(GRenderThreadTime), FPlatformTime::ToMilliseconds(GRHIThreadTime), Graphics,
				*When, Words.IsEmpty() ? TEXT("none") : *Words, Made, Slow, ShadersLeft());
		}
	}
	Inner->Before = MoveTemp(Now);
}

/**
 * Behind the welcome screen: everything that Metal takes a while for, so that the first trip and fall needn't.
 * The screen hides the world completely and Unreal doesn't draw it. So in the end a few frames of it are drawn there all the same:
 * whatever they still have to wait for, nobody sees. Once as over finished land and once as elsewhere, because the two are drawn in different ways.
 */
void UZoomiesPace::WarmUp(double Seconds)
{
	FPacePipelines* const Ahead = Inner->Ahead.Get();
	if (!Ahead) return;
	Ahead->Watch();
	const UZoomiesStage* const Stage = UZoomiesStage::Get(this);
	UGameViewportClient* const View = GetWorld()->GetGameViewport();
	const auto Say = [&](const TCHAR* When)
	{
		UE_LOG(LogZoomies, Log, TEXT("Smoothness: %d pipelines were made ahead %s, %.1f s of work, done after %.1f s, for %d materials and Unreal's own shaders. %u more were slow in the hidden pictures. Memory %.1f GB before, %.1f GB now"),
			Ahead->GetMade(), When, Ahead->GetWork(), Inner->AheadFor, Ahead->GetMaterials(), Inner->InHiding, Inner->Used, GigabytesUsed());
		UE_LOG(LogZoomies, Log, TEXT("Pipelines: %s. For the other materials %s"), *Ahead->GetUsed(), *Ahead->GetPasses());
		Inner->Step = EAhead::Done;
		Inner->bAbsent = Ahead->GetAbsent() > 0;
	};
	// The player's own tick has just said so for this frame.
	const bool bWaits = Stage && Stage->GetStage() == EZoomiesStage::Space, bHidden = bWaits && View && View->bDisableWorldRendering;
	const auto Next = [&](EAhead Step) { Inner->Step = Step; Inner->Waited = 0; };
	const auto AddTestArea = [&] { if (!Inner->bTestArea) Ahead->AddMaterials(TestArea, false); Inner->bTestArea = true; };
	const auto AddKnown = [&] { Inner->Used = GigabytesUsed(); Ahead->AddUsed(Inner->Record->GetHere(), FPaceRecord::GetElsewhere()); Ahead->AddOwn(); };
	const auto AddRest = [&] { for (const TCHAR* const Where : Everywhere) Ahead->AddMaterials(Where, true); Ahead->AddWorld(*GetWorld()); };
	if (Stage && !bWaits && Inner->Step != EAhead::Late && !Inner->bAsked[IsFinished()])
	{
		// He didn't wait. What is missing is made on the way, and the trip waits for it in space.
		if (Inner->Step == EAhead::Begin) { AddKnown(); AddRest(); }
		if (Inner->bFinished) AddTestArea();
		Inner->bAgain = true;
		Next(EAhead::Late);
	}
	else if (Stage && !bWaits && Inner->Step != EAhead::Late && Inner->Step != EAhead::Done) Say(TEXT("before he left"));
	if (Inner->Step == EAhead::Done)
	{
		// What nobody waits for.
		if (bWaits) Ahead->Collect(.002);
		else Ahead->CollectUsed(.001);
		if (Inner->bAbsent && Ahead->GetAbsent() == 0)
		{
			Inner->bAbsent = false;
			UE_LOG(LogZoomies, Log, TEXT("Pipelines: the last shaders are there %s: %s"), bWaits ? TEXT("before he left") : TEXT("on the way"), *Ahead->GetUsed());
		}
		Ahead->Finish();
		return;
	}
	Inner->AheadFor += Seconds;
	Inner->Waited += Seconds;
	// On the way a twentieth of each frame: long frames come when he has left early, and then there is the most to do.
	Ahead->Collect(bWaits ? .006 : FMath::Clamp(Seconds * .05, .002, .02));

	// Shaders that no material had yet were asked for by the first look at it, and with them there is more to make.
	const auto IsReady = [&]
	{
		if (Ahead->GetLeft() > 0) return false;
		if (ShadersLeft() > 0 && Inner->Waited < Patience) { Inner->bAgain = true; return false; }
		if (Inner->bAgain) { Inner->bAgain = false; Ahead->CollectAgain(!IsFinished()); Ahead->AddWorld(*GetWorld()); return false; }
		Inner->bAsked[IsFinished()] = true;
		return true;
	};
	const auto BeginEarth = [&]
	{
		Inner->bFinished = false;
		Show(true);
		Ahead->CollectAgain(true);
		Ahead->AddWorld(*GetWorld());
		Next(EAhead::Earth);
	};

	switch (Inner->Step)
	{
	case EAhead::Begin:
		// Until the world has begun to play and the parts have said what they have.
		if (Inner->Waited < 1) return;
		AddKnown();
		// Finished land first: the test area and the wonders need the most.
		AddTestArea();
		AddRest();
		Inner->bFinished = true;
		Show(true);
		Next(EAhead::Finished);
		return;
	case EAhead::Finished:
	case EAhead::Earth:
		if (!IsReady()) return;
		Inner->Undrawn = bHidden ? Hidden : 0;
		Inner->HiddenSince = PipelineStateCache::GetPSORuntimeCreationStats();
		Next(Inner->Step == EAhead::Finished ? EAhead::FinishedDrawn : EAhead::EarthDrawn);
		return;
	case EAhead::FinishedDrawn:
	case EAhead::EarthDrawn:
		if (Inner->Undrawn-- > 0)
		{
			if (bHidden) View->bDisableWorldRendering = false;
			return;
		}
		// Shaders that these frames asked for.
		if (ShadersLeft() > 0 && Inner->Waited < Patience) return;
		Inner->InHiding += SlowOnes(PipelineStateCache::GetPSORuntimeCreationStats()) - SlowOnes(Inner->HiddenSince);
		if (Inner->Step == EAhead::FinishedDrawn) { BeginEarth(); return; }
		// Finished land's light takes some 200 MB. Unreal would hold on to them for as long as he looks at the welcome screen, and longer.
		ENQUEUE_RENDER_COMMAND(FreeHiddenPictures)([](FRHICommandListImmediate&) { GRenderTargetPool.FreeUnusedResources(); });
		Say(TEXT("behind the welcome screen"));
		return;
	case EAhead::Late:
		if (IsReady()) Say(TEXT("partly on the way"));
		return;
	default:
		return;
	}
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
