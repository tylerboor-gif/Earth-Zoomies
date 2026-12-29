#pragma once

#include "CoreMinimal.h"
#include "GameFramework/PlayerController.h"

#include "ZoomiesPlayer.generated.h"

class AZoomiesFlyer;
class AZoomiesGlobe;
class SWidget;
class SZoomiesMenu;
struct FPlace;

/** The player: opens and closes the menus and starts each drop. */
UCLASS()
class AZoomiesPlayer : public APlayerController
{
	GENERATED_BODY()

public:
	virtual void BeginPlay() override;
	virtual void EndPlay(const EEndPlayReason::Type Reason) override;
	virtual void SetupInputComponent() override;

private:
	void OpenMenu();
	void CloseMenu();
	void DropAt(const FPlace& Place);
	FText Reading() const;
	FText Credits() const;
	AZoomiesFlyer* Flyer() const;

	UPROPERTY() TObjectPtr<AZoomiesGlobe> Globe;
	TSharedPtr<SZoomiesMenu> Menu;
	TSharedPtr<SWidget> Display;
	bool bDropped = false;
};
