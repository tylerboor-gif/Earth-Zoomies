#pragma once

#include "CoreMinimal.h"
#include "InputCoreTypes.h"
#include "Subsystems/GameInstanceSubsystem.h"

#include "ZoomiesInput.generated.h"

class UInputAction;
class UInputMappingContext;

namespace ZoomiesActions
{
	inline const FName Move(TEXT("Move"));               // 2D: X right, Y forward. WASD and arrows
	inline const FName Look(TEXT("Look"));               // 2D: mouse, X right, Y up
	inline const FName Rise(TEXT("Rise"));               // 1D: Space +1, C -1
	inline const FName Boost(TEXT("Boost"));             // Shift, held
	inline const FName Brake(TEXT("Brake"));             // X, held
	inline const FName HeroLanding(TEXT("HeroLanding")); // E
	inline const FName Laser(TEXT("Laser"));             // F
	inline const FName Parachute(TEXT("Parachute"));     // G. Only if he wears one: ZoomiesSettings::Parachute
	inline const FName Recover(TEXT("Recover"));         // R: out of whatever he is stuck in, into a hover
	inline const FName View(TEXT("View"));               // V: turns ZoomiesSettings::FirstPerson over
	inline const FName FreeMouse(TEXT("FreeMouse"));     // M, with or without Shift: the pointer may leave the window
	inline const FName Places(TEXT("Places"));           // T: asks where to go next, over the running flight
	inline const FName Help(TEXT("Help"));               // H: shows the controls
	inline const FName Pause(TEXT("Pause"));             // Esc and P
}

/** One line on the controls screen. Move has four of them, Rise has two. */
struct FZoomiesControl
{
	FName Name;
	FText Group;
	FText Title;
	/** What it works now. Empty if the player gave its key to something else. */
	TArray<FKey> Keys;
	/** Can't be changed. */
	bool bFixed = false;
	/** Works only while this one of ZoomiesSettings is on. None: always. */
	FName Needs;

	FName Action;
	bool bAlongY = false;
	bool bNegative = false;
	TArray<FKey> Usual;
};

/** The player's controls, made in code. Ask for an action by name; never bind a key yourself. */
UCLASS()
class ZOOMIESCORE_API UZoomiesInput : public UGameInstanceSubsystem
{
	GENERATED_BODY()

public:
	/** Null where no game is running. */
	static UZoomiesInput* Get(const UObject* WorldContext);

	virtual void Initialize(FSubsystemCollectionBase& Collection) override;

	/** Null for a name that is not in ZoomiesActions. */
	const UInputAction* Find(FName Name) const;
	const UInputMappingContext* GetKeys() const { return Keys; }

	/** In the order in which a screen shows them. */
	const TArray<FZoomiesControl>& GetControls() const { return Controls; }
	/** "F", or "Space / C" for an action with more than one control. For hints. */
	FText GetKeyText(FName Action) const;
	/**
	 * Gives a control this key instead of the ones it has, and remembers it. Whatever had the key loses it.
	 * False if the key can't be used: it belongs to a control that can't be changed, or it moves the mouse.
	 */
	bool Rebind(FName Control, const FKey& Key);
	void ResetKeys();
	FSimpleMulticastDelegate OnKeys;

private:
	enum class EKind : uint8 { Button, Line, Plane };
	UInputAction* Add(FName Name, EKind Kind);
	void Map();
	void Remember();

	UPROPERTY() TMap<FName, TObjectPtr<UInputAction>> Actions;
	UPROPERTY() TObjectPtr<UInputMappingContext> Keys;
	TArray<FZoomiesControl> Controls;
};
