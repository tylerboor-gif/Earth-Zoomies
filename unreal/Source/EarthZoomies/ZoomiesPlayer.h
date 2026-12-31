#pragma once

#include "CoreMinimal.h"
#include "GameFramework/PlayerController.h"

#include "ZoomiesPlayer.generated.h"

class AZoomiesFlyer;
class FZoomiesDisplay;
class FZoomiesScreensLink;
class SZoomiesScreens;
class UZoomiesStage;
class UZoomiesTrip;
enum class EZoomiesPage : uint8;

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

	/** Closes whatever screen is open and plays on. */
	void CloseScreens();
	/** Hovers in front of the gate to a wonder. */
	void VisitWonder(int32 Visit);
	/** Starts teaching the keys from the beginning. */
	void ForgetHints();
	UZoomiesTrip* GetTravel() const { return Trip; }

private:
	void Open(EZoomiesPage Page, const FKey& CloseKey = FKey());
	/** The welcome screen goes down to the place on its globe and melts into the real Earth. */
	void Leave(double Lat, double Lon);
	void TickWelcome(float Seconds);
	/** Shift+M: the pointer may leave the window while he flies on. Holding a mouse button still turns him. */
	void FreeMouse(bool bFree);
	/** Gives the mouse and the keys to the flight, or shares the mouse with the rest of the Mac. */
	void PlayOn();
	/** True on the welcome screen, before the first trip. */
	bool IsWelcome() const;
	void Follow(FName Setting);
	AZoomiesFlyer* Flyer() const;

	UPROPERTY(VisibleAnywhere, Category = "Zoomies") TObjectPtr<UZoomiesTrip> Trip;
	UPROPERTY() TObjectPtr<UZoomiesStage> Stage;
	TSharedPtr<FZoomiesScreensLink> Link;
	TSharedPtr<FZoomiesDisplay> Display;
	/** The screen the player uses now. */
	TSharedPtr<SZoomiesScreens> Screens;
	/** The welcome screen on its way out. Only to look at. */
	TSharedPtr<SZoomiesScreens> Leaving;
	float Melt = 1.0f;
	bool bMouseFree = false;
};
