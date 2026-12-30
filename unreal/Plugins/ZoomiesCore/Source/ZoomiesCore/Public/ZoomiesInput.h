#pragma once

#include "CoreMinimal.h"
#include "Subsystems/GameInstanceSubsystem.h"

#include "ZoomiesInput.generated.h"

class UInputAction;
class UInputMappingContext;

namespace ZoomiesActions
{
	inline const FName Move(TEXT("Move"));           // 2D: X right, Y forward. WASD and arrows
	inline const FName Look(TEXT("Look"));           // 2D: mouse, X right, Y up
	inline const FName Rise(TEXT("Rise"));           // 1D: Space +1, C -1
	inline const FName Boost(TEXT("Boost"));         // Shift, held
	inline const FName Brake(TEXT("Brake"));         // X, held
	inline const FName Laser(TEXT("Laser"));         // F
	inline const FName Parachute(TEXT("Parachute")); // G
	inline const FName View(TEXT("View"));           // V
	inline const FName Pause(TEXT("Pause"));         // Esc and P
}

/** The player's controls, made in code. Ask for an action by name; never bind a key yourself. */
UCLASS()
class ZOOMIESCORE_API UZoomiesInput : public UGameInstanceSubsystem
{
	GENERATED_BODY()

public:
	virtual void Initialize(FSubsystemCollectionBase& Collection) override;

	/** Null for a name that is not in ZoomiesActions. */
	const UInputAction* Find(FName Name) const;
	const UInputMappingContext* GetKeys() const { return Keys; }

private:
	enum class EKind : uint8 { Button, Line, Plane };
	UInputAction* Add(FName Name, EKind Kind);

	UPROPERTY() TMap<FName, TObjectPtr<UInputAction>> Actions;
	UPROPERTY() TObjectPtr<UInputMappingContext> Keys;
};
