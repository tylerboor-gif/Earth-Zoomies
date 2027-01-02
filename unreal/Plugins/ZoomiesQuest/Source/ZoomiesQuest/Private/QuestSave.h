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
	/** False once he has put the quest away. Hermes keeps quiet then. */
	UPROPERTY() bool bOn = true;
	/** Ids of the quests that Hermes has told him about. */
	UPROPERTY() TArray<FName> Heard;
	/** How many signs burn, for quests that are under way. */
	UPROPERTY() TMap<FName, int32> Lit;
	/** Prizes that he has, but doesn't want to use. */
	UPROPERTY() TArray<FName> Unused;
};
