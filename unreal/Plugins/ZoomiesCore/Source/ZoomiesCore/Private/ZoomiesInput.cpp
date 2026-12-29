#include "ZoomiesInput.h"

#include "InputAction.h"
#include "InputCoreTypes.h"
#include "InputMappingContext.h"
#include "InputModifiers.h"

void UZoomiesInput::Initialize(FSubsystemCollectionBase& Collection)
{
	Super::Initialize(Collection);
	Keys = NewObject<UInputMappingContext>(this, TEXT("ZoomiesKeys"));

	const auto Bind = [this](UInputAction* Action, const FKey& Key, bool bAlongY = false, bool bNegative = false)
	{
		FEnhancedActionKeyMapping& Mapping = Keys->MapKey(Action, Key);
		if (bNegative) Mapping.Modifiers.Add(NewObject<UInputModifierNegate>(Keys));
		// A key only gives X. The swizzle's default order, YXZ, turns that into Y.
		if (bAlongY) Mapping.Modifiers.Add(NewObject<UInputModifierSwizzleAxis>(Keys));
	};

	UInputAction* Move = Add(ZoomiesActions::Move, EKind::Plane);
	Bind(Move, EKeys::W, true);
	Bind(Move, EKeys::Up, true);
	Bind(Move, EKeys::S, true, true);
	Bind(Move, EKeys::Down, true, true);
	Bind(Move, EKeys::D);
	Bind(Move, EKeys::Right);
	Bind(Move, EKeys::A, false, true);
	Bind(Move, EKeys::Left, false, true);

	Bind(Add(ZoomiesActions::Look, EKind::Plane), EKeys::Mouse2D);

	UInputAction* Rise = Add(ZoomiesActions::Rise, EKind::Line);
	Bind(Rise, EKeys::SpaceBar);
	Bind(Rise, EKeys::C, false, true);

	UInputAction* Boost = Add(ZoomiesActions::Boost, EKind::Button);
	Bind(Boost, EKeys::LeftShift);
	Bind(Boost, EKeys::RightShift);

	Bind(Add(ZoomiesActions::Brake, EKind::Button), EKeys::X);
	Bind(Add(ZoomiesActions::Laser, EKind::Button), EKeys::F);
	Bind(Add(ZoomiesActions::Parachute, EKind::Button), EKeys::G);
	Bind(Add(ZoomiesActions::View, EKind::Button), EKeys::V);

	// Esc ends play in the editor before the game hears it, so P pauses as well.
	UInputAction* Pause = Add(ZoomiesActions::Pause, EKind::Button);
	Pause->bTriggerWhenPaused = true;
	Bind(Pause, EKeys::Escape);
	Bind(Pause, EKeys::P);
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

const UInputAction* UZoomiesInput::Find(FName Name) const
{
	const TObjectPtr<UInputAction>* Found = Actions.Find(Name);
	return Found ? Found->Get() : nullptr;
}
