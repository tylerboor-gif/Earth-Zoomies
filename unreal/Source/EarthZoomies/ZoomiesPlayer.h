#pragma once

#include "CoreMinimal.h"
#include "GameFramework/PlayerController.h"

#include "ZoomiesPlayer.generated.h"

class AZoomiesFlyer;
class AZoomiesGlobe;
class SWidget;
class SZoomiesMenu;
struct FPlace;
struct FZoomiesPassage;
struct FZoomiesThrow;

/** The player: opens and closes the menus and starts each drop. */
UCLASS()
class AZoomiesPlayer : public APlayerController
{
	GENERATED_BODY()

public:
	virtual void BeginPlay() override;
	virtual void EndPlay(const EEndPlayReason::Type Reason) override;
	virtual void SetupInputComponent() override;
	virtual void PlayerTick(float Seconds) override;

private:
	void OpenMenu();
	void CloseMenu();
	/** Looks up the ground's height first, so that every fall is equally long. */
	void DropAt(const FPlace& Place);
	void StartFall(double Lon, double Lat, TOptional<double> GroundHeight);
	/** Hovers in front of the gate to a wonder. */
	void VisitWonder(int32 Visit);
	void PassThrough(const FZoomiesPassage& Passage);
	/** The quest's last ring throws him to another place on Earth. */
	void ThrowTo(const FZoomiesThrow& There);
	/** The flash that hides a jump from one place to another. */
	void Flash();
	/** Back on the Earth, wherever he was. */
	void ComeHome();
	FText Reading() const;
	FText Credits() const;
	AZoomiesFlyer* Flyer() const;

	UPROPERTY() TObjectPtr<AZoomiesGlobe> Globe;
	TSharedPtr<SZoomiesMenu> Menu;
	TSharedPtr<SWidget> Display;
	FTimerHandle GivingUp;
	int32 Asked = 0; // counts drops, so that a late answer to an older one is ignored
	int32 Frames = 0; // since the log last heard about the frame rate
	double Passed = 0;
	double Slowest = 0;
	bool bFinding = false;
	bool bDropped = false;
};
