#include "ZoomiesQuest.h"

#include "../Core/QuestPlay.h"
#include "Camera/PlayerCameraManager.h"
#include "Engine/GameViewportClient.h"
#include "Engine/World.h"
#include "GameFramework/Pawn.h"
#include "GameFramework/PlayerController.h"
#include "Kismet/GameplayStatics.h"
#include "QuestSave.h"
#include "QuestThings.h"
#include "QuestTrail.h"
#include "QuestView.h"
#include "Sound/SoundBase.h"
#include "ZoomiesCoreLog.h"
#include "ZoomiesEarth.h"
#include "ZoomiesFlightComponent.h"
#include "ZoomiesLaserComponent.h"
#include "ZoomiesPortals.h"

#define LOCTEXT_NAMESPACE "ZoomiesQuest"

namespace
{
	const FString Slot(TEXT("EarthZoomiesQuests"));
	constexpr double Unknown = 1e9;
	constexpr double OverRing = 3000;      // metres above a ring from which to look for the ground
	constexpr double ComesOut = 3500;      // metres north of the wonder at which the throw ends
	constexpr double ThrowSpeed = 140;     // m/s
	constexpr double TailFrom = 60;        // m/s; slower than this he leaves no fire behind him
	constexpr double TailFull = 260;
	constexpr float BeamReach = 300000;    // cm

	FText Text(const char* Words) { return FText::FromString(FString(ANSI_TO_TCHAR(Words))); }

	/** What the rules ask about the Earth. */
	struct FQuestWorld final : zquest::World
	{
		const UZoomiesEarth* Earth = nullptr;
		const AActor* Him = nullptr;

		virtual zquest::Vec up(zquest::Vec At) const override { return QuestLook::Plain(Earth->UpAt(QuestLook::Cm(At))); }
		virtual double height(zquest::Vec At) const override
		{
			const FVector Here = QuestLook::Cm(At), From = Here + Earth->UpAt(Here) * OverRing * 100;
			FHitResult Hit;
			return Earth->FindGround(From, Hit, Him, OverRing * 4) ? FVector::Dist(From, Hit.ImpactPoint) / 100 - OverRing : Unknown;
		}
	};
}

struct UZoomiesQuest::FMind
{
	FQuestWorld World;
	TUniquePtr<zquest::Play> Play;
	double Heat = 0;       // of his tail, 0 to 1
	double Kick = 0;       // seconds left of the fire after a thunder start
	double GiftShown = 0;
	bool bCalled = false;  // the player has heard of this quest
	bool bGifted = false;  // the prize's change to the flight is in place
	bool bChosen = false;
};

UZoomiesQuest* UZoomiesQuest::Get(const UObject* WorldContext)
{
	const UWorld* World = WorldContext ? WorldContext->GetWorld() : nullptr;
	return World ? World->GetSubsystem<UZoomiesQuest>() : nullptr;
}

bool UZoomiesQuest::ShouldCreateSubsystem(UObject* Outer) const
{
	const UWorld* World = Cast<UWorld>(Outer);
	return Super::ShouldCreateSubsystem(Outer) && World && World->IsGameWorld();
}

TStatId UZoomiesQuest::GetStatId() const { RETURN_QUICK_DECLARE_CYCLE_STAT(UZoomiesQuest, STATGROUP_Tickables); }

void UZoomiesQuest::OnWorldBeginPlay(UWorld& World)
{
	Super::OnWorldBeginPlay(World);
	Mind = MakePimpl<FMind>();
	Earth = UZoomiesEarth::Get(this);
	Portals = UZoomiesPortals::Get(this);
	Mind->World.Earth = Earth;
	if (Earth) Earth->OnOriginMoved.AddUObject(this, &UZoomiesQuest::FollowOrigin);

	Saved = Cast<UZoomiesQuestSave>(UGameplayStatics::LoadGameFromSlot(Slot, 0));
	if (!Saved) Saved = NewObject<UZoomiesQuestSave>(this);

	if (UGameViewportClient* Screen = World.GetGameViewport())
	{
		View = SNew(SZoomiesQuestView);
		Screen->AddViewportWidgetContent(View.ToSharedRef(), 2);
	}
}

void UZoomiesQuest::Deinitialize()
{
	if (Earth) Earth->OnOriginMoved.RemoveAll(this);
	const UWorld* World = GetWorld();
	if (UGameViewportClient* Screen = World ? World->GetGameViewport() : nullptr; Screen && View) Screen->RemoveViewportWidgetContent(View.ToSharedRef());
	View.Reset();
	Mind.Reset();
	Super::Deinitialize();
}

void UZoomiesQuest::FollowOrigin(const FTransform& OldToNew)
{
	if (UZoomiesQuestTrail* Tail = Trail.Get()) Tail->Rebase(OldToNew);
	if (!Mind || !Mind->Play) return;
	Mind->Play->rebase(
		[&OldToNew](zquest::Vec At) { return QuestLook::Metres(OldToNew.TransformPositionNoScale(QuestLook::Cm(At))); },
		[&OldToNew](zquest::Vec Way) { return QuestLook::Plain(OldToNew.TransformVectorNoScale(QuestLook::Way(Way))); });
	if (Rings) Rings->Show(Mind->Play->rings(), Mind->Play->nextRing());
}

// ---- which quest, and what he has won

bool UZoomiesQuest::IsInstalled(const char* Wonder) const
{
	if (!Portals) return false;
	const FName Id(ANSI_TO_TCHAR(Wonder));
	for (const FZoomiesVisit& Visit : Portals->GetVisits()) if (Visit.Id == Id) return true;
	return false;
}

/** The first one in the list that he hasn't won and whose wonder is on this computer. */
void UZoomiesQuest::ChooseQuest()
{
	Mind->bChosen = true;
	Mind->bCalled = false;
	if (!Saved->bOn) return;
	for (const zquest::Quest& Quest : zquest::allQuests())
	{
		if (Saved->Won.Contains(FName(ANSI_TO_TCHAR(Quest.id))) || !IsInstalled(Quest.wonder)) continue;
		Mind->Play = MakeUnique<zquest::Play>(Quest, Mind->World, FPlatformTime::Cycles());
		UE_LOG(LogZoomies, Log, TEXT("Quest: %s is waiting"), ANSI_TO_TCHAR(Quest.id));
		return;
	}
	UE_LOG(LogZoomies, Log, TEXT("Quest: none to play. Won so far: %d"), Saved->Won.Num());
}

void UZoomiesQuest::Drop()
{
	Mind->Play.Reset();
	if (Rings) Rings->Destroy();
	if (Lock) Lock->Destroy();
	Rings = nullptr;
	Lock = nullptr;
}

FText UZoomiesQuest::GetButton() const
{
	if (!Mind || !Saved) return LOCTEXT("ButtonOff", "Quest: off");
	if (Mind->Play || !Mind->bChosen) return Saved->bOn ? LOCTEXT("ButtonOn", "Quest: on") : LOCTEXT("ButtonOff", "Quest: off");
	bool bAny = false;
	for (const zquest::Quest& Quest : zquest::allQuests()) bAny |= IsInstalled(Quest.wonder);
	if (!bAny) return LOCTEXT("ButtonNeeds", "Quest: needs a wonder");
	return Saved->bOn ? LOCTEXT("ButtonAgain", "Quest: play again") : LOCTEXT("ButtonOff", "Quest: off");
}

FText UZoomiesQuest::PressButton()
{
	if (!Mind || !Saved) return FText::GetEmpty();
	const zquest::Quest* Installed = nullptr;
	for (const zquest::Quest& Quest : zquest::allQuests()) if (!Installed && IsInstalled(Quest.wonder)) Installed = &Quest;
	if (!Installed)
	{
		const zquest::Quest& First = zquest::allQuests().front();
		return FText::Format(LOCTEXT("Needs", "\"{0}\" plays in {1}. Leave the download Wonder-{2} in your Downloads folder and open the game again."),
			Text(First.title), Text(First.place), Text(First.wonder));
	}
	if (Mind->Play)
	{
		Saved->bOn = false;
		Drop();
		Keep();
		return FText::GetEmpty();
	}
	// Off, or all of them won. What he has won stays his.
	Saved->bOn = true;
	Keep();
	ChooseQuest();
	if (!Mind->Play) Mind->Play = MakeUnique<zquest::Play>(*Installed, Mind->World, FPlatformTime::Cycles());
	Mind->Play->hurry();
	return FText::Format(LOCTEXT("Begins", "\"{0}\" begins once you fly."), Text(Mind->Play->facts().title));
}

void UZoomiesQuest::Keep()
{
	UGameplayStatics::AsyncSaveGameToSlot(Saved, Slot, 0);
}

bool UZoomiesQuest::FindFlyer()
{
	const APlayerController* Player = GetWorld()->GetFirstPlayerController();
	APawn* Him = Player ? Player->GetPawn() : nullptr;
	UZoomiesFlightComponent* Now = Him ? Him->FindComponentByClass<UZoomiesFlightComponent>() : nullptr;
	if (Now != Flight.Get())
	{
		Flight = Now;
		Trail.Reset();
		Mind->bGifted = false;
		if (Now)
		{
			Laser = Him->FindComponentByClass<UZoomiesLaserComponent>();
			Now->OnFlightEvent.AddUniqueDynamic(this, &UZoomiesQuest::HearFlight);
		}
	}
	Mind->World.Him = Him;
	if (Now && !Mind->bGifted) GiveGifts();
	return Now != nullptr;
}

/** Everything he has ever won, for as long as he flies. */
void UZoomiesQuest::GiveGifts()
{
	Mind->bGifted = true;
	for (const zquest::Quest& Quest : zquest::allQuests())
	{
		const FName Id(ANSI_TO_TCHAR(Quest.id));
		if (!Saved->Won.Contains(Id)) continue;
		TMap<FName, double> Times, Plus;
		for (const zquest::Change& Change : Quest.times) Times.Add(FName(ANSI_TO_TCHAR(Change.number)), Change.by);
		for (const zquest::Change& Change : Quest.plus) Plus.Add(FName(ANSI_TO_TCHAR(Change.number)), Change.by);
		Flight->SetUpgrade(Id, Times, Plus);
		if (!Trail.IsValid())
		{
			UZoomiesQuestTrail* Tail = NewObject<UZoomiesQuestTrail>(Flight->GetOwner());
			Tail->RegisterComponent();
			Trail = Tail;
		}
	}
}

// ---- each frame

void UZoomiesQuest::Tick(float Seconds)
{
	Super::Tick(Seconds);
	if (!Mind || !Earth || !Portals || !Saved) return;
	const bool bFlyer = FindFlyer();
	// The flight stands still in the menu and while he watches the Earth from space.
	const bool bPlaying = bFlyer && Flight->IsComponentTickEnabled() && !GetWorld()->IsPaused();
	if (View) View->Now.bShown = bPlaying;
	if (!bPlaying) return;
	if (!Mind->bChosen) ChooseQuest();

	const FZoomiesFlightState& State = Flight->GetState();
	FVector At, Velocity;
	Flight->GetTravelForecast(At, Velocity);

	Mind->Kick = FMath::Max(0.0, Mind->Kick - Seconds);
	if (UZoomiesQuestTrail* Tail = Trail.Get())
	{
		const bool bFlying = State.Move == EZoomiesMove::Flight;
		const double Goal = !bFlying ? 0 : FMath::Max(Mind->Kick > 0 ? 1.0 : 0.0, State.bBoosting ? FMath::Clamp((State.Speed - TailFrom) / (TailFull - TailFrom), 0.0, 1.0) : 0.0);
		Mind->Heat = FMath::FInterpTo(Mind->Heat, Goal, static_cast<double>(Seconds), Goal > Mind->Heat ? 12.0 : 3.0);
		Tail->Follow(At, Velocity, Mind->Heat);
	}

	if (!Mind->Play)
	{
		if (View) View->Now = FQuestShown();
		return;
	}
	zquest::Play& Play = *Mind->Play;
	const zquest::Quest& Quest = Play.facts();
	const FName Wonder(ANSI_TO_TCHAR(Quest.wonder)), InsideOf = Portals->GetInside();
	const FTransform Stage = InsideOf.IsNone() ? FTransform::Identity : Portals->GetStage();

	zquest::Senses Now;
	Now.playing = true;
	Now.falling = State.bOpeningFall || State.bWaiting || State.Move == EZoomiesMove::Parachute;
	Now.inside = InsideOf == Wonder;
	Now.elsewhere = !InsideOf.IsNone() && !Now.inside;
	Now.at = QuestLook::Metres(Stage.InverseTransformPositionNoScale(At));
	Now.velocity = QuestLook::Metres(Velocity);
	Now.facing = QuestLook::Plain(Flight->GetAim());
	FVector Gate;
	if (InsideOf.IsNone())
	{
		if (!Portals->GetGate(Wonder, At, Gate)) return;
		Now.gate = QuestLook::Metres(Gate);
	}
	else if (Portals->GetWayOut(Gate)) Now.wayOut = QuestLook::Metres(Stage.InverseTransformPositionNoScale(Gate));

	if (Now.inside && Play.stage() == zquest::Stage::Lock && Laser.IsValid() && Laser->IsOn())
	{
		// The beams go where the camera looks.
		FVector Eye;
		FRotator Look;
		GetWorld()->GetFirstPlayerController()->GetPlayerViewPoint(Eye, Look);
		const FVector Way = Look.Vector();
		FHitResult Hit;
		FCollisionQueryParams Params(SCENE_QUERY_STAT(ZoomiesQuest), false, Flight->GetOwner());
		const bool bHit = GetWorld()->LineTraceSingleByChannel(Hit, Eye, Eye + Way * BeamReach, ECC_Visibility, Params);
		Now.beam = true;
		Now.beamFrom = QuestLook::Metres(Stage.InverseTransformPositionNoScale(Eye));
		Now.beamWay = QuestLook::Plain(Way);
		Now.beamReach = (bHit ? Hit.Distance : BeamReach) / 100;
	}

	Play.tick(Seconds, Now);
	ShowThings(Stage);
	// May move him to the other side of the Earth, so nothing after this may use where he was.
	Hear(Stage);
	if (Mind->Play) ShowWords();
}

void UZoomiesQuest::ShowThings(const FTransform& Stage)
{
	const zquest::Play& Play = *Mind->Play;
	const bool bInside = Portals->GetInside() == FName(ANSI_TO_TCHAR(Play.facts().wonder));
	if (!Play.rings().empty() && !Rings) Rings = GetWorld()->SpawnActor<AZoomiesQuestRings>();
	if (Rings)
	{
		Rings->Show(Play.rings(), Play.nextRing());
		Rings->SetActorHiddenInGame(!Portals->GetInside().IsNone());
	}
	if (bInside && !Lock)
	{
		Lock = GetWorld()->SpawnActor<AZoomiesQuestLock>(AZoomiesQuestLock::StaticClass(), Stage);
		if (Lock) Lock->Build(Play.facts());
	}
	else if (!bInside && Lock)
	{
		Lock->Destroy();
		Lock = nullptr;
	}
	const bool bTaken = Play.stage() == zquest::Stage::Escape || Play.stage() == zquest::Stage::Home || Play.stage() == zquest::Stage::Done;
	if (Lock) Lock->Show(Play.signsLit(), bTaken);
}

void UZoomiesQuest::Hear(const FTransform& Here)
{
	using zquest::What;
	const zquest::Quest& Quest = Mind->Play->facts();
	const std::vector<zquest::Event> Events = Mind->Play->events();
	bool bThrown = false, bFinished = false;
	for (const zquest::Event& Event : Events)
	{
		const FVector At = Here.TransformPositionNoScale(QuestLook::Cm(Event.at));
		switch (Event.what)
		{
		case What::Called:
			Mind->bCalled = true;
			PlaySound(TEXT("Call"));
			break;
		case What::RingPassed:
			if (Rings) Rings->Burst(Event.index);
			PlaySound(TEXT("Ring"), 1, FMath::Pow(2.0f, Event.index * 4 / 12.0f));
			break;
		case What::Thrown: bThrown = true; break;
		// A step up the scale for each sign.
		case What::SignLit: PlaySound(TEXT("Light"), 1, FMath::Pow(2.0f, (Event.index * 2 + (Event.index > 1 ? 1 : 0)) / 12.0f)); break;
		case What::SignsOut:
			if (Lock) Lock->Refuse(Event.index);
			PlaySound(TEXT("Wrong"));
			break;
		case What::Refused: PlaySound(TEXT("Locked")); break;
		case What::Unlocked: PlaySound(TEXT("Open")); break;
		case What::Taken:
			PlaySound(TEXT("Take"));
			Saved->Won.AddUnique(FName(ANSI_TO_TCHAR(Quest.id)));
			Keep();
			GiveGifts();
			UE_LOG(LogZoomies, Log, TEXT("Quest: %s won"), ANSI_TO_TCHAR(Quest.id));
			break;
		case What::Strike:
		{
			const FVector Up = Portals->GetInside().IsNone() ? Earth->UpAt(At) : FVector::UpVector;
			FHitResult Hit;
			FCollisionQueryParams Params(SCENE_QUERY_STAT(ZoomiesQuestStrike), true, Flight->GetOwner());
			const FVector Sky = At + Up * 32000;
			const bool bGround = GetWorld()->LineTraceSingleByChannel(Hit, Sky, At - Up * 60000, ECC_Pawn, Params);
			if (AZoomiesQuestStrike* Strike = GetWorld()->SpawnActor<AZoomiesQuestStrike>())
			{
				Strike->Build(Sky, bGround ? Hit.ImpactPoint : At - Up * 20000, FMath::Rand());
				PlaySound(TEXT("Thunder"), FMath::FRandRange(0.6f, 1.0f), FMath::FRandRange(0.85f, 1.15f));
			}
			break;
		}
		case What::Finished: bFinished = true; break;
		default: break;
		}
	}

	if (bThrown)
	{
		PlaySound(TEXT("Throw"));
		// From the north, high enough to see the gate below him. A degree of latitude is 111.2 km.
		FZoomiesThrow Throw;
		Throw.Lon = Quest.lon;
		Throw.Lat = Quest.lat + ComesOut / 111200;
		Throw.Altitude = Quest.arrive;
		Throw.Velocity = FVector(0, ThrowSpeed, -ThrowSpeed * 0.12) * 100;
		UE_LOG(LogZoomies, Log, TEXT("Quest: thrown to %s"), ANSI_TO_TCHAR(Quest.wonder));
		if (!OnThrown.IsBound()) UE_LOG(LogZoomies, Warning, TEXT("Quest: nobody listens to OnThrown, so he has to fly there himself"));
		OnThrown.Broadcast(Throw);
	}
	if (bFinished)
	{
		Drop();
		ChooseQuest(); // the next one, if there is one
		if (View) View->Now = FQuestShown();
	}
}

/** Everything on the screen, from what the rules say. */
void UZoomiesQuest::ShowWords()
{
	const zquest::Play& Play = *Mind->Play;
	const zquest::Quest& Quest = Play.facts();
	if (!View) return;
	FQuestShown& Now = View->Now;
	const bool bElsewhere = !Portals->GetInside().IsNone() && Portals->GetInside() != FName(ANSI_TO_TCHAR(Quest.wonder));
	const bool bShown = !bElsewhere;
	Now.bShown = bShown;
	Now.Title = Text(Quest.title).ToUpper();
	Now.Task = Text(Play.task().c_str());
	Now.Note = Text(Play.note());
	const zquest::Stage Stage = Play.stage();
	Now.Steps = Stage == zquest::Stage::Rings ? static_cast<int32>(Play.rings().size()) : Stage == zquest::Stage::Lock ? static_cast<int32>(Quest.signs.size()) : 0;
	Now.Done = Stage == zquest::Stage::Rings ? Play.nextRing() : Play.signsLit();
	Now.Words = Text(Play.words());
	Now.WordsShown = static_cast<float>(Play.wordsShown());
	Now.GiftTitle = Text(Quest.giftTitle);
	Now.Gift = Text(Quest.gift);
	Mind->GiftShown = FMath::FInterpConstantTo(Mind->GiftShown, Play.showsGift() ? 1.0 : 0.0, static_cast<double>(GetWorld()->GetDeltaSeconds()), 3.0);
	Now.GiftShown = static_cast<float>(Mind->GiftShown);

	zquest::Vec To;
	Now.bMarker = Play.target(To);
	if (!Now.bMarker) return;
	const APlayerController* Player = GetWorld()->GetFirstPlayerController();
	const FTransform Here = Portals->GetInside().IsNone() ? FTransform::Identity : Portals->GetStage();
	const FVector Goal = Here.TransformPositionNoScale(QuestLook::Cm(To));
	FVector Eye;
	FRotator Look;
	Player->GetPlayerViewPoint(Eye, Look);
	const double Away = FVector::Dist(Flight->GetOwner()->GetActorLocation(), Goal) / 100;
	// Miles for far, feet for near, like the flight display.
	Now.Distance = Away > 480 ? FText::Format(LOCTEXT("Miles", "{0} mi"), FText::AsNumber(Away / 1609.344, &FNumberFormattingOptions().SetMaximumFractionalDigits(Away > 16000 ? 0 : 1)))
		: FText::Format(LOCTEXT("Feet", "{0} ft"), FText::AsNumber(FMath::RoundToInt(Away * 3.28084 / 10) * 10));

	int32 Wide = 0, High = 0;
	Player->GetViewportSize(Wide, High);
	FVector2D Pixel;
	const FVector Seen = Look.UnrotateVector(Goal - Eye);
	Now.bAside = true;
	if (Wide > 0 && High > 0 && Seen.X > 0 && Player->ProjectWorldLocationToScreen(Goal, Pixel, true))
	{
		Now.MarkerAt = Pixel / FVector2D(Wide, High);
		Now.bAside = Now.MarkerAt.X < 0.05 || Now.MarkerAt.X > 0.95 || Now.MarkerAt.Y < 0.08 || Now.MarkerAt.Y > 0.88;
	}
	if (Now.bAside)
	{
		// Out of view: on an oval around the middle, where he has to turn. Straight behind him, that is to the side.
		FVector2D Way(Seen.Y, -Seen.Z);
		if (Way.Size() < 1) Way = FVector2D(1, 0);
		Now.Aside = Way.GetSafeNormal();
		Now.MarkerAt = FVector2D(0.5 + 0.40 * Now.Aside.X, 0.48 + 0.34 * Now.Aside.Y);
	}
}

void UZoomiesQuest::PlaySound(const TCHAR* Name, float Volume, float Pitch)
{
	const FName Key(Name);
	if (!Sounds.Contains(Key)) Sounds.Add(Key, LoadObject<USoundBase>(nullptr, *FString::Printf(TEXT("/ZoomiesQuest/Sounds/%s.%s"), Name, Name)));
	if (USoundBase* Sound = Sounds[Key]) UGameplayStatics::PlaySound2D(this, Sound, Volume, Pitch);
}

void UZoomiesQuest::HearFlight(EZoomiesEvent Event, FVector, FVector Direction, double, double Strength)
{
	if (Event != EZoomiesEvent::ThunderStart || !Mind) return;
	Mind->Kick = 0.7;
	if (UZoomiesQuestTrail* Tail = Trail.Get()) Tail->Burst(Direction);
	PlaySound(TEXT("Kick"), FMath::Lerp(0.6f, 1.0f, static_cast<float>(Strength)));
}

#undef LOCTEXT_NAMESPACE
