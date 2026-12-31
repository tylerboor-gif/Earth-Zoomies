#pragma once

#include "CoreMinimal.h"
#include "GameFramework/PlayerController.h"

#include "ZoomiesPlayer.generated.h"

class AZoomiesFlyer;
class SWidget;
class SZoomiesMenu;
class UZoomiesStage;
class UZoomiesTrip;

/** The player: opens and closes the screens, and says who has the mouse. Travelling is UZoomiesTrip's part. */
UCLASS()
class AZoomiesPlayer : public APlayerController
{
	GENERATED_BODY()

public:
	AZoomiesPlayer();

	virtual void BeginPlay() override;
	virtual void EndPlay(const EEndPlayReason::Type Reason) override;
	virtual void SetupInputComponent() override;
	virtual void PlayerTick(float Seconds) override;

private:
	void OpenMenu();
	void CloseMenu();
	/** Shift+M: the pointer may leave the window while he flies on. Holding a mouse button still turns him. */
	void FreeMouse(bool bFree);
	/** Gives the mouse and the keys to the flight, or shares the mouse with the rest of the Mac. */
	void PlayOn();
	/** True on the welcome screen, before the first trip. */
	bool IsWelcome() const;
	FText Reading() const;
	FText Credits() const;
	AZoomiesFlyer* Flyer() const;

	UPROPERTY(VisibleAnywhere, Category = "Zoomies") TObjectPtr<UZoomiesTrip> Trip;
	UPROPERTY() TObjectPtr<UZoomiesStage> Stage;
	TSharedPtr<SZoomiesMenu> Menu;
	TSharedPtr<SWidget> Display;
	bool bMouseFree = false;
};
