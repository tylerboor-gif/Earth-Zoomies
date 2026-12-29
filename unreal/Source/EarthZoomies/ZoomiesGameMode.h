#pragma once

#include "CoreMinimal.h"
#include "GameFramework/GameModeBase.h"

#include "ZoomiesGameMode.generated.h"

/** Builds the game in an empty map: the Earth, the flyer and the menus. */
UCLASS()
class AZoomiesGameMode : public AGameModeBase
{
	GENERATED_BODY()

public:
	AZoomiesGameMode();
	virtual void InitGame(const FString& MapName, const FString& Options, FString& ErrorMessage) override;
};
