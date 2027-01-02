#include "ZoomiesQuest.h"

#include "../Core/QuestPlay.h"
#include "Camera/PlayerCameraManager.h"
#include "Engine/GameViewportClient.h"
#include "Engine/World.h"
#include "GameFramework/Pawn.h"
#include "GameFramework/PlayerController.h"
#include "Kismet/GameplayStatics.h"
#include "Misc/CommandLine.h"
#include "Misc/Parse.h"
#include "QuestSave.h"
#include "QuestThings.h"
#include "QuestTrail.h"
#include "QuestView.h"
#include "Sound/SoundBase.h"
#include "ZoomiesCoreLog.h"
#include "ZoomiesEarth.h"
#include "ZoomiesFlightComponent.h"
#include "ZoomiesInput.h"
#include "ZoomiesLaserComponent.h"
#include "ZoomiesPortals.h"
#include "ZoomiesSettings.h"
#include "ZoomiesStage.h"

#define LOCTEXT_NAMESPACE "ZoomiesQuest"

namespace
{
	const FString Slot(TEXT("EarthZoomiesQuests"));
	constexpr double Unknown = 1e9;
	constexpr double OverRing = 3000;      // metres above a ring from which to look for the ground
	constexpr double TailFrom = 60;        // m/s; slower than this he leaves no fire behind him
	constexpr double TailFull = 260;
	constexpr float BeamReach = 300000;    // cm

	/** The name of this plugin's control in the table of UZoomiesInput. */
	const FName QuestAction(TEXT("Quest"));

	FText Plain(const char* Words) { return FText::FromString(FString(ANSI_TO_TCHAR(Words))); }
	FName IdOf(const zquest::Quest& Quest) { return FName(ANSI_TO_TCHAR(Quest.id)); }
	const zquest::Quest& QuestAt(int32 Index) { return zquest::allQuests()[Index]; }

	/** For the log, which is how we learn what happened on somebody's computer. */
	const TCHAR* NameOf(zquest::What What)
	{
		static const TCHAR* const Names[] = { TEXT("called"), TEXT("rings laid"), TEXT("ring"), TEXT("left in peace"), TEXT("last ring"), TEXT("in the wonder"), TEXT("sign lit"), TEXT("wrong sign"),
			TEXT("signs out"), TEXT("still locked"), TEXT("unlocked"), TEXT("prize taken"), TEXT("bolt"), TEXT("escaped"), TEXT("finished") };
		static_assert(UE_ARRAY_COUNT(Names) == static_cast<int32>(zquest::What::Finished) + 1);
		return Names[static_cast<int32>(What)];
	}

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
	double Standing = 0;      // seconds on his feet
	double CalledAt = -10;    // when Hermes last called
	int32 Index = INDEX_NONE; // the quest in Play
	bool bGifted = false;     // the prizes' changes to the flight are in place
	bool bFire = false;       // he leaves fire behind him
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
	return Super::ShouldCreateSubsystem(Outer) && World && World->IsGameWorld() && !FParse::Param(FCommandLine::Get(), TEXT("NoQuest"));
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

int32 UZoomiesQuest::Subject() const
{
	if (!Mind || !Saved) return INDEX_NONE;
	if (Mind->Play) return Mind->Index;
	int32 Last = INDEX_NONE;
	const int32 Count = static_cast<int32>(zquest::allQuests().size());
	for (int32 Index = 0; Index < Count; ++Index)
	{
		if (!IsInstalled(QuestAt(Index).wonder)) continue;
		if (!Saved->Won.Contains(IdOf(QuestAt(Index)))) return Index;
		Last = Index;
	}
	return Last;
}

/** The first one in the list that he hasn't won and whose wonder is on this computer. */
void UZoomiesQuest::ChooseQuest()
{
	Mind->bChosen = true;
	const int32 Next = Subject();
	if (Next != INDEX_NONE && !Saved->Won.Contains(IdOf(QuestAt(Next)))) Begin(Next);
	else UE_LOG(LogZoomies, Log, TEXT("Quest: none to play. Won so far: %d"), Saved->Won.Num());
}

/** From where he left it on an evening before. */
void UZoomiesQuest::Begin(int32 Index)
{
	const zquest::Quest& Quest = QuestAt(Index);
	const FName Id = IdOf(Quest);
	zquest::Before Before;
	Before.heard = Saved->Heard.Contains(Id);
	Before.lit = Saved->Lit.FindRef(Id);
	Mind->Index = Index;
	Mind->Play = MakeUnique<zquest::Play>(Quest, Mind->World, FPlatformTime::Cycles(), Before);
	UE_LOG(LogZoomies, Log, TEXT("Quest: %s is %s, %d signs lit"), *Id.ToString(), Saved->bOn ? TEXT("waiting") : TEXT("put away"), Before.lit);
}

void UZoomiesQuest::Drop()
{
	Mind->Play.Reset();
	Mind->Index = INDEX_NONE;
	if (Rings) Rings->Destroy();
	if (Lock) Lock->Destroy();
	Rings = nullptr;
	Lock = nullptr;
}

EZoomiesQuestState UZoomiesQuest::GetState() const
{
	const int32 Index = Subject();
	if (Index == INDEX_NONE) return EZoomiesQuestState::Missing;
	if (!Mind->Play && Saved->Won.Contains(IdOf(QuestAt(Index)))) return EZoomiesQuestState::Won;
	if (!Saved->bOn) return EZoomiesQuestState::Away;
	return Mind->Play && Mind->Play->stage() != zquest::Stage::Rest ? EZoomiesQuestState::Playing : EZoomiesQuestState::Waiting;
}

FText UZoomiesQuest::GetTitle() const
{
	return Plain(QuestAt(FMath::Max(0, Subject())).title);
}

FText UZoomiesQuest::GetLine() const
{
	const zquest::Quest& Quest = QuestAt(FMath::Max(0, Subject()));
	const int32 Burning = Saved ? Saved->Lit.FindRef(IdOf(Quest)) : 0;
	switch (GetState())
	{
	case EZoomiesQuestState::Missing: return FText::Format(LOCTEXT("LineMissing", "This quest plays in {0} of {1}, and they aren't on this computer yet."), Plain(Quest.place), Plain(Quest.wonder));
	case EZoomiesQuestState::Won: return FText::Format(LOCTEXT("LineWon", "Done. \"{0}\" is yours for good."), GetGiftTitle());
	case EZoomiesQuestState::Playing: return Plain(Mind->Play->task().c_str());
	default: return Burning > 0 ? FText::Format(LOCTEXT("LineHalf", "Waiting in {0}. The signs you lit, {1} of {2}, still burn."), Plain(Quest.place), Burning, static_cast<int32>(Quest.signs.size()))
		: LOCTEXT("LineWaiting", "Hermes, god of thieves, has a job for you. Gold rings in the sky lead there.");
	}
}

FText UZoomiesQuest::GetNote() const
{
	return Mind && Mind->Play && Saved->bOn ? Plain(Mind->Play->note()) : FText::GetEmpty();
}

bool UZoomiesQuest::GetGoal(FVector& Place) const
{
	zquest::Vec To;
	if (!Mind || !Mind->Play || !Saved->bOn || !Portals || !Mind->Play->target(To)) return false;
	const FTransform Here = Portals->GetInside().IsNone() ? FTransform::Identity : Portals->GetStage();
	Place = Here.TransformPositionNoScale(QuestLook::Cm(To));
	return true;
}

bool UZoomiesQuest::HasBegun() const
{
	const int32 Index = Subject();
	if (Index == INDEX_NONE) return false;
	const FName Id = IdOf(QuestAt(Index));
	return Saved->Won.Contains(Id) || Saved->Lit.FindRef(Id) > 0 || (Mind->Play && Mind->Play->stage() != zquest::Stage::Rest);
}

void UZoomiesQuest::Toggle()
{
	switch (GetState())
	{
	case EZoomiesQuestState::Missing: Tell(GetLine(), 6); break;
	case EZoomiesQuestState::Won: Tell(FText::Format(LOCTEXT("IsWon", "\"{0}\" is done. Esc, then Quest, plays it again"), GetTitle())); break;
	case EZoomiesQuestState::Playing:
		// He meant to take it up, and Hermes was a moment faster.
		if (GetWorld()->GetTimeSeconds() - Mind->CalledAt < 1.5) break;
		PutAway();
		Tell(Words("Quest put away. {quest} takes it up again"));
		break;
	default:
		TakeUp();
		break;
	}
}

void UZoomiesQuest::PutAway()
{
	if (!Mind || !Saved) return;
	// He has the prize already. Only the lightning would be left to come back to.
	if (Mind->Play && Mind->Play->stage() >= zquest::Stage::Escape) { Mind->Play.Reset(); return; }
	Saved->bOn = false;
	Keep();
	UE_LOG(LogZoomies, Log, TEXT("Quest: put away"));
}

void UZoomiesQuest::TakeUp()
{
	if (!Mind || !Saved || GetState() == EZoomiesQuestState::Missing) return;
	if (GetState() == EZoomiesQuestState::Won) { StartOver(); return; }
	Saved->bOn = true;
	Keep();
	if (!Mind->Play) ChooseQuest();
	if (Mind->Play) Mind->Play->wake();
	UE_LOG(LogZoomies, Log, TEXT("Quest: taken up"));
}

void UZoomiesQuest::StartOver()
{
	const int32 Index = Subject();
	if (Index == INDEX_NONE) return;
	const FName Id = IdOf(QuestAt(Index));
	Saved->bOn = true;
	Saved->Lit.Remove(Id);
	Saved->Heard.Remove(Id);
	Keep();
	Drop();
	Mind->bChosen = true;
	Begin(Index);
	Mind->Play->wake();
}

bool UZoomiesQuest::HasGift() const
{
	const int32 Index = Subject();
	return Index != INDEX_NONE && Saved->Won.Contains(IdOf(QuestAt(Index)));
}

bool UZoomiesQuest::IsGiftOn() const
{
	return HasGift() && !Saved->Unused.Contains(IdOf(QuestAt(Subject())));
}

void UZoomiesQuest::SetGiftOn(bool bOn)
{
	if (!HasGift()) return;
	const FName Id = IdOf(QuestAt(Subject()));
	if (bOn) Saved->Unused.Remove(Id);
	else Saved->Unused.AddUnique(Id);
	Keep();
	Mind->bGifted = false; // the next frame does it
}

FText UZoomiesQuest::GetGiftTitle() const { return Plain(QuestAt(FMath::Max(0, Subject())).giftTitle); }
FText UZoomiesQuest::GetGiftLine() const { return Words(QuestAt(FMath::Max(0, Subject())).gift); }

/** With the player's own keys in it. */
FText UZoomiesQuest::Words(const char* Line) const
{
	FString Said(ANSI_TO_TCHAR(Line));
	const UZoomiesInput* Input = UZoomiesInput::Get(this);
	const TTuple<const TCHAR*, FName, FText> Keys[] =
	{
		{ TEXT("{laser}"), ZoomiesActions::Laser, LOCTEXT("NoLaserKey", "pick a key under Esc, Controls") },
		{ TEXT("{boost}"), ZoomiesActions::Boost, LOCTEXT("NoBoostKey", "your boost key") },
		{ TEXT("{quest}"), QuestAction, LOCTEXT("NoQuestKey", "Esc, then Quest,") },
	};
	for (const auto& [Mark, Action, None] : Keys)
	{
		if (!Said.Contains(Mark)) continue;
		FString Key = Input ? Input->GetKeyText(Action).ToString() : FString();
		// Both Shifts do the same.
		if (Key.EndsWith(TEXT("Shift"))) Key = TEXT("Shift");
		Said.ReplaceInline(Mark, Key.IsEmpty() ? *None.ToString() : *Key);
	}
	return FText::FromString(Said);
}

void UZoomiesQuest::Tell(const FText& Line, float Seconds) const
{
	if (UZoomiesStage* Game = UZoomiesStage::Get(this)) Game->Say(Line, Seconds);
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

/** Everything he has ever won and wants to use, for as long as he flies. */
void UZoomiesQuest::GiveGifts()
{
	Mind->bGifted = true;
	bool bFire = false;
	for (const zquest::Quest& Quest : zquest::allQuests())
	{
		const FName Id = IdOf(Quest);
		if (!Saved->Won.Contains(Id)) continue;
		TMap<FName, double> Times, Plus;
		// Without any numbers in it, an upgrade changes nothing.
		if (!Saved->Unused.Contains(Id))
		{
			bFire = true;
			for (const zquest::Change& Change : Quest.times) Times.Add(FName(ANSI_TO_TCHAR(Change.number)), Change.by);
			for (const zquest::Change& Change : Quest.plus) Plus.Add(FName(ANSI_TO_TCHAR(Change.number)), Change.by);
		}
		Flight->SetUpgrade(Id, Times, Plus);
	}
	if (bFire && !Trail.IsValid())
	{
		UZoomiesQuestTrail* Tail = NewObject<UZoomiesQuestTrail>(Flight->GetOwner());
		Tail->RegisterComponent();
		Trail = Tail;
	}
	Mind->bFire = bFire;
}

// ---- each frame

void UZoomiesQuest::Tick(float Seconds)
{
	Super::Tick(Seconds);
	if (!Mind || !Earth || !Portals || !Saved) return;
	const bool bFlyer = FindFlyer();
	if (!Mind->bChosen) ChooseQuest();
	// Not on a trip or in the first fall. The flight stands still behind a menu and while he watches the Earth from space.
	const UZoomiesStage* Game = UZoomiesStage::Get(this);
	const bool bPlaying = bFlyer && Game && Game->GetStage() == EZoomiesStage::Free && Flight->IsComponentTickEnabled() && !GetWorld()->IsPaused();
	if (View) View->Now.bShown = bPlaying && !bScreenOpen;
	if (!bPlaying) return;

	const FZoomiesFlightState& State = Flight->GetState();
	FVector At, Velocity;
	Flight->GetTravelForecast(At, Velocity);

	Mind->Kick = FMath::Max(0.0, Mind->Kick - Seconds);
	if (UZoomiesQuestTrail* Tail = Trail.Get())
	{
		const bool bFlying = Mind->bFire && State.Move == EZoomiesMove::Flight;
		const double Goal = !bFlying ? 0 : FMath::Max(Mind->Kick > 0 ? 1.0 : 0.0, State.bBoosting ? FMath::Clamp((State.Speed - TailFrom) / (TailFull - TailFrom), 0.0, 1.0) : 0.0);
		Mind->Heat = FMath::FInterpTo(Mind->Heat, Goal, static_cast<double>(Seconds), Goal > Mind->Heat ? 12.0 : 3.0);
		Tail->Follow(At, Velocity, Mind->Heat);
	}

	// Put away, or nothing to play: nothing of it is to be seen. What is won burns on until he leaves the wonder.
	if (!Mind->Play || !Saved->bOn)
	{
		if (View) View->Now = FQuestShown();
		if (Rings) { Rings->Destroy(); Rings = nullptr; }
		if (Lock && (Mind->Play || Portals->GetInside().IsNone())) { Lock->Destroy(); Lock = nullptr; }
		return;
	}
	zquest::Play& Play = *Mind->Play;
	const zquest::Quest& Quest = Play.facts();
	const FName Wonder(ANSI_TO_TCHAR(Quest.wonder)), InsideOf = Portals->GetInside();
	const FTransform Stage = InsideOf.IsNone() ? FTransform::Identity : Portals->GetStage();

	zquest::Senses Now;
	Now.playing = true;
	Now.flying = State.Move == EZoomiesMove::Flight && !State.bDiving;
	Now.falling = State.bOpeningFall || State.bCarried || State.bWaiting || State.Move == EZoomiesMove::Parachute;
	Now.busy = bScreenOpen;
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
	if (Mind->Play && Game->GetStage() == EZoomiesStage::Free) ShowWords();
	else if (View) View->Now.bShown = false;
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
	const FName Id = IdOf(Quest);
	const std::vector<zquest::Event> Events = Mind->Play->events();
	bool bThrown = false, bFinished = false;
	for (const zquest::Event& Event : Events)
	{
		const FVector At = Here.TransformPositionNoScale(QuestLook::Cm(Event.at));
		switch (Event.what)
		{
		case What::Called:
			Mind->CalledAt = GetWorld()->GetTimeSeconds();
			if (!Saved->Heard.Contains(Id)) { Saved->Heard.Add(Id); Keep(); }
			MakeSound(TEXT("Call"));
			break;
		case What::RingPassed:
			if (Rings) Rings->Burst(Event.index);
			MakeSound(TEXT("Ring"), 1, FMath::Pow(2.0f, Event.index * 4 / 12.0f));
			break;
		case What::Thrown: bThrown = true; break;
		// A step up the scale for each sign.
		case What::SignLit:
			MakeSound(TEXT("Light"), 1, FMath::Pow(2.0f, (Event.index * 2 + (Event.index > 1 ? 1 : 0)) / 12.0f));
			Saved->Lit.Add(Id, Event.index + 1);
			Keep();
			break;
		case What::Wrong:
			if (Lock) Lock->Refuse(Event.index);
			MakeSound(TEXT("Wrong"));
			break;
		case What::SignsOut:
			Saved->Lit.Remove(Id);
			Keep();
			break;
		case What::Refused: MakeSound(TEXT("Locked")); break;
		case What::Unlocked: MakeSound(TEXT("Open")); break;
		case What::Taken:
			MakeSound(TEXT("Take"));
			Saved->Won.AddUnique(Id);
			Saved->Lit.Remove(Id);
			Saved->Unused.Remove(Id);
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
				MakeSound(TEXT("Thunder"), FMath::FRandRange(0.6f, 1.0f), FMath::FRandRange(0.85f, 1.15f));
			}
			break;
		}
		case What::Finished: bFinished = true; break;
		default: break;
		}
	}

	for (const zquest::Event& Event : Events) if (Event.what != What::Strike) UE_LOG(LogZoomies, Log, TEXT("Quest: %s %d"), NameOf(Event.what), Event.index);
	if (bThrown) Throw();
	if (bFinished)
	{
		Mind->Play.Reset();
		ChooseQuest(); // the next one, if there is one
		if (View) View->Now = FQuestShown();
	}
}

/** Across the Earth like any other trip. He falls towards the wonder's gate, and if it is open by then, right into it. */
void UZoomiesQuest::Throw()
{
	const zquest::Quest& Quest = Mind->Play->facts();
	MakeSound(TEXT("Throw"));
	UE_LOG(LogZoomies, Log, TEXT("Quest: thrown to %s"), ANSI_TO_TCHAR(Quest.wonder));
	FZoomiesSpot Spot;
	Spot.Title = Plain(Quest.wonder);
	Spot.Lat = Quest.lat;
	Spot.Lon = Quest.lon;
	Spot.Heading = Quest.heading;
	UZoomiesStage::Get(this)->Go(Spot);
	Tell(Words(Quest.thrown), 5);
}

/** Everything on the screen, from what the rules say. */
void UZoomiesQuest::ShowWords()
{
	const zquest::Play& Play = *Mind->Play;
	const zquest::Quest& Quest = Play.facts();
	if (!View) return;
	FQuestShown& Now = View->Now;
	const bool bElsewhere = !Portals->GetInside().IsNone() && Portals->GetInside() != FName(ANSI_TO_TCHAR(Quest.wonder));
	Now.bShown = !bElsewhere && !bScreenOpen;
	Now.Title = Plain(Quest.title).ToUpper();
	Now.Task = Plain(Play.task().c_str());
	Now.Note = Plain(Play.note());
	const UZoomiesInput* Input = UZoomiesInput::Get(this);
	Now.Key = Input ? Input->GetKeyText(QuestAction) : FText::GetEmpty();
	const zquest::Stage Stage = Play.stage();
	Now.Steps = Stage == zquest::Stage::Rings ? static_cast<int32>(Play.rings().size()) : Stage == zquest::Stage::Lock ? static_cast<int32>(Quest.signs.size()) : 0;
	Now.Done = Stage == zquest::Stage::Rings ? Play.nextRing() : Play.signsLit();
	Now.Words = Words(Play.words());
	Now.WordsShown = static_cast<float>(Play.wordsShown());
	Now.GiftTitle = Plain(Quest.giftTitle);
	Now.Gift = Words(Quest.gift);
	Mind->GiftShown = FMath::FInterpConstantTo(Mind->GiftShown, Play.showsGift() ? 1.0 : 0.0, static_cast<double>(GetWorld()->GetDeltaSeconds()), 3.0);
	Now.GiftShown = static_cast<float>(Mind->GiftShown);

	// Everything is in the air, and how he gets there from his feet isn't plain to everyone. The game itself says it once, so this waits.
	Now.Help = FText::GetEmpty();
	Mind->Standing = Flight->GetState().Move == EZoomiesMove::Ground ? Mind->Standing + GetWorld()->GetDeltaSeconds() : 0;
	if (Mind->Standing > 12 && !Now.Task.IsEmpty() && Input)
	{
		const FZoomiesControl* Up = Input->GetControls().FindByPredicate([](const FZoomiesControl& One) { return One.Name == TEXT("Up"); });
		if (Up && !Up->Keys.IsEmpty()) Now.Help = FText::Format(LOCTEXT("TakeOff", "On foot? {0} twice, and you fly"), Up->Keys[0].GetDisplayName());
	}

	FVector Goal;
	Now.bMarker = GetGoal(Goal);
	if (!Now.bMarker) return;
	const APlayerController* Player = GetWorld()->GetFirstPlayerController();
	FVector Eye;
	FRotator Look;
	Player->GetPlayerViewPoint(Eye, Look);
	const double Away = FVector::Dist(Flight->GetOwner()->GetActorLocation(), Goal) / 100;
	// Miles for far, feet for near, or what the player has chosen for the flight display.
	const UZoomiesSettings* Settings = UZoomiesSettings::Get(this);
	const bool bMetric = Settings && Settings->GetChoice(ZoomiesSettings::Units) == 1;
	const auto Far = [](double Number, double Round) { return FText::AsNumber(Number, &FNumberFormattingOptions().SetMaximumFractionalDigits(Number > Round ? 0 : 1)); };
	if (bMetric) Now.Distance = Away > 950 ? FText::Format(LOCTEXT("Kilometres", "{0} km"), Far(Away / 1000, 10)) : FText::Format(LOCTEXT("Metres", "{0} m"), FText::AsNumber(FMath::RoundToInt(Away / 5) * 5));
	else Now.Distance = Away > 480 ? FText::Format(LOCTEXT("Miles", "{0} mi"), Far(Away / 1609.344, 10))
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
		// The oval leaves room for the task and Hermes above it, and for the flight display below.
		FVector2D Way(Seen.Y, -Seen.Z);
		if (Way.Size() < 1) Way = FVector2D(1, 0);
		Now.Aside = Way.GetSafeNormal();
		Now.MarkerAt = FVector2D(0.5 + 0.40 * Now.Aside.X, 0.53 + 0.21 * Now.Aside.Y);
	}
}

void UZoomiesQuest::MakeSound(const TCHAR* Name, float Volume, float Pitch)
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
	MakeSound(TEXT("Kick"), FMath::Lerp(0.6f, 1.0f, static_cast<float>(Strength)));
}

#undef LOCTEXT_NAMESPACE
