#pragma once

#include "CoreMinimal.h"
#include "GameFramework/SaveGame.h"

#include "QuestSave.generated.h"

/** What the player keeps from one evening to the next. */
UCLASS()
class UZoomiesQuestSave : public USaveGame
{
	GENERATED_BODY()

public:
	/** Ids of the quests whose prize is his. */
	UPROPERTY() TArray<FName> Won;
	UPROPERTY() bool bOn = true;
};
