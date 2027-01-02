#include "ZoomiesInput.h"

#include "Engine/Engine.h"
#include "Engine/GameInstance.h"
#include "Engine/World.h"
#include "EnhancedInputLibrary.h"
#include "InputAction.h"
#include "InputMappingContext.h"
#include "InputModifiers.h"
#include "Misc/ConfigCacheIni.h"
#include "ZoomiesSettings.h"

#define LOCTEXT_NAMESPACE "ZoomiesInput"

namespace
{
	const TCHAR* const KeySection = TEXT("EarthZoomies.Keys");
	const TCHAR* const NoKey = TEXT("-");

	FZoomiesControl Control(const TCHAR* Name, const FText& Group, const FText& Title, FName Action, TArray<FKey> Usual, bool bAlongY = false, bool bNegative = false)
	{
		FZoomiesControl New;
		New.Name = Name;
		New.Group = Group;
		New.Title = Title;
		New.Action = Action;
		New.Usual = MoveTemp(Usual);
		New.Keys = New.Usual;
		New.bAlongY = bAlongY;
		New.bNegative = bNegative;
		return New;
	}

	/** In the order in which a screen shows them. */
	TArray<FZoomiesControl> MakeControls()
	{
		const FText Flying = LOCTEXT("Flying", "Flying");
		const FText Powers = LOCTEXT("Powers", "Powers");
		const FText Game = LOCTEXT("Game", "Game");
		TArray<FZoomiesControl> List =
		{
			Control(TEXT("Forward"), Flying, LOCTEXT("Forward", "Forward"), ZoomiesActions::Move, { EKeys::W, EKeys::Up }, true),
			Control(TEXT("Back"), Flying, LOCTEXT("Back", "Back"), ZoomiesActions::Move, { EKeys::S, EKeys::Down }, true, true),
			Control(TEXT("Left"), Flying, LOCTEXT("Left", "Left"), ZoomiesActions::Move, { EKeys::A, EKeys::Left }, false, true),
			Control(TEXT("Right"), Flying, LOCTEXT("Right", "Right"), ZoomiesActions::Move, { EKeys::D, EKeys::Right }),
			Control(TEXT("Look"), Flying, LOCTEXT("Look", "Look and steer"), ZoomiesActions::Look, { EKeys::Mouse2D }),
			Control(TEXT("Up"), Flying, LOCTEXT("Up", "Up, jump, take off"), ZoomiesActions::Rise, { EKeys::SpaceBar }),
			Control(TEXT("Down"), Flying, LOCTEXT("Down", "Down, dive"), ZoomiesActions::Rise, { EKeys::C }, false, true),
			Control(TEXT("Boost"), Flying, LOCTEXT("Boost", "Boost, run"), ZoomiesActions::Boost, { EKeys::LeftShift, EKeys::RightShift }),
			Control(TEXT("Brake"), Flying, LOCTEXT("Brake", "Brake to a hover"), ZoomiesActions::Brake, { EKeys::X }),

			Control(TEXT("Laser"), Powers, LOCTEXT("Laser", "Laser eyes on and off"), ZoomiesActions::Laser, { EKeys::F }),
			Control(TEXT("HeroLanding"), Powers, LOCTEXT("HeroLanding", "Superhero landing"), ZoomiesActions::HeroLanding, { EKeys::E }),
			Control(TEXT("Parachute"), Powers, LOCTEXT("Parachute", "Parachute, if you wear one"), ZoomiesActions::Parachute, { EKeys::G }),

			Control(TEXT("Places"), Game, LOCTEXT("Places", "Go somewhere else"), ZoomiesActions::Places, { EKeys::T }),
			Control(TEXT("Quest"), Game, LOCTEXT("Quest", "Quest: put away, take up again"), TEXT("Quest"), { EKeys::Q }),
			Control(TEXT("View"), Game, LOCTEXT("View", "Through his eyes, or from behind"), ZoomiesActions::View, { EKeys::V }),
			Control(TEXT("FreeMouse"), Game, LOCTEXT("FreeMouse", "Free the mouse, catch it again"), ZoomiesActions::FreeMouse, { EKeys::M }),
			Control(TEXT("Recover"), Game, LOCTEXT("Recover", "Stuck? Back to a hover"), ZoomiesActions::Recover, { EKeys::R }),
			Control(TEXT("Help"), Game, LOCTEXT("Help", "Show the controls"), ZoomiesActions::Help, { EKeys::H }),
			// Esc ends play in the editor before the game hears it, so P pauses as well.
			Control(TEXT("Pause"), Game, LOCTEXT("Pause", "Pause and settings"), ZoomiesActions::Pause, { EKeys::Escape, EKeys::P }),
		};
		for (FZoomiesControl& One : List) One.bFixed = One.Action == ZoomiesActions::Look || One.Action == ZoomiesActions::Pause;
		List.FindByPredicate([](const FZoomiesControl& One) { return One.Action == ZoomiesActions::Parachute; })->Needs = ZoomiesSettings::Parachute;
		return List;
	}
}

UZoomiesInput* UZoomiesInput::Get(const UObject* WorldContext)
{
	const UWorld* World = GEngine ? GEngine->GetWorldFromContextObject(WorldContext, EGetWorldErrorMode::ReturnNull) : nullptr;
	const UGameInstance* Game = World ? World->GetGameInstance() : nullptr;
	return Game ? Game->GetSubsystem<UZoomiesInput>() : nullptr;
}

void UZoomiesInput::Initialize(FSubsystemCollectionBase& Collection)
{
	Super::Initialize(Collection);
	Keys = NewObject<UInputMappingContext>(this, TEXT("ZoomiesKeys"));

	Add(ZoomiesActions::Move, EKind::Plane);
	Add(ZoomiesActions::Look, EKind::Plane);
	Add(ZoomiesActions::Rise, EKind::Line);
	for (const FName Name : { ZoomiesActions::Boost, ZoomiesActions::Brake, ZoomiesActions::HeroLanding, ZoomiesActions::Laser, ZoomiesActions::Parachute,
		ZoomiesActions::Recover, ZoomiesActions::View, ZoomiesActions::FreeMouse, ZoomiesActions::Places, ZoomiesActions::Help, FName(TEXT("Quest")) }) Add(Name, EKind::Button);
	Add(ZoomiesActions::Pause, EKind::Button)->bTriggerWhenPaused = true;

	Controls = MakeControls();
	for (FZoomiesControl& One : Controls)
	{
		FString Saved;
		if (One.bFixed || !GConfig->GetString(KeySection, *One.Name.ToString(), Saved, GGameUserSettingsIni) || Saved.IsEmpty()) continue;
		const FKey Key(*Saved);
		if (Saved == NoKey) One.Keys.Empty();
		else if (Key.IsValid()) One.Keys = { Key };
	}
	Map();
}

UInputAction* UZoomiesInput::Add(FName Name, EKind Kind)
{
	UInputAction* Action = NewObject<UInputAction>(this, Name);
	Action->ValueType = Kind == EKind::Plane ? EInputActionValueType::Axis2D
		: Kind == EKind::Line ? EInputActionValueType::Axis1D
		: EInputActionValueType::Boolean;
	// W and S together, or Space and C, cancel out instead of the larger one winning.
	if (Kind != EKind::Button) Action->AccumulationBehavior = EInputActionAccumulationBehavior::Cumulative;
	Actions.Add(Name, Action);
	return Action;
}

void UZoomiesInput::Map()
{
	Keys->UnmapAll();
	for (const FZoomiesControl& One : Controls)
	{
		for (const FKey& Key : One.Keys)
		{
			FEnhancedActionKeyMapping& Mapping = Keys->MapKey(Actions.FindChecked(One.Action), Key);
			if (One.bNegative) Mapping.Modifiers.Add(NewObject<UInputModifierNegate>(Keys));
			// A key only gives X. The swizzle's default order, YXZ, turns that into Y.
			if (One.bAlongY) Mapping.Modifiers.Add(NewObject<UInputModifierSwizzleAxis>(Keys));
		}
	}
	UEnhancedInputLibrary::RequestRebuildControlMappingsUsingContext(Keys);
	OnKeys.Broadcast();
}

const UInputAction* UZoomiesInput::Find(FName Name) const
{
	const TObjectPtr<UInputAction>* Found = Actions.Find(Name);
	return Found ? Found->Get() : nullptr;
}

FText UZoomiesInput::GetKeyText(FName Action) const
{
	TArray<FText> Names;
	for (const FZoomiesControl& One : Controls)
	{
		if (One.Action == Action && !One.Keys.IsEmpty()) Names.Add(One.Keys[0].GetDisplayName());
	}
	return FText::Join(LOCTEXT("Or", " / "), Names);
}

bool UZoomiesInput::Rebind(FName Name, const FKey& Key)
{
	FZoomiesControl* Changed = Controls.FindByPredicate([Name](const FZoomiesControl& One) { return One.Name == Name; });
	if (!Changed || Changed->bFixed || !Key.IsValid() || Key.IsAxis1D() || Key.IsAxis2D() || Key.IsAxis3D()) return false;
	if (Controls.ContainsByPredicate([&Key](const FZoomiesControl& One) { return One.bFixed && One.Keys.Contains(Key); })) return false;
	for (FZoomiesControl& One : Controls) One.Keys.Remove(Key);
	Changed->Keys = { Key };
	Remember();
	Map();
	return true;
}

void UZoomiesInput::ResetKeys()
{
	for (FZoomiesControl& One : Controls) One.Keys = One.Usual;
	Remember();
	Map();
}

void UZoomiesInput::Remember()
{
	for (const FZoomiesControl& One : Controls)
	{
		if (One.bFixed) continue;
		// A control with its usual keys follows them if a later version changes them.
		if (One.Keys == One.Usual) GConfig->RemoveKey(KeySection, *One.Name.ToString(), GGameUserSettingsIni);
		else GConfig->SetString(KeySection, *One.Name.ToString(), One.Keys.IsEmpty() ? NoKey : *One.Keys[0].ToString(), GGameUserSettingsIni);
	}
	GConfig->Flush(false, GGameUserSettingsIni);
}

#undef LOCTEXT_NAMESPACE
