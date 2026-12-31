#include "ZoomiesGameMode.h"

#include "Engine/Engine.h"
#include "Engine/World.h"
#include "GameFramework/HUD.h"
#include "GameFramework/WorldSettings.h"
#include "HAL/IConsoleManager.h"
#include "ZoomiesFlyer.h"
#include "ZoomiesPlayer.h"

AZoomiesGameMode::AZoomiesGameMode()
{
	DefaultPawnClass = AZoomiesFlyer::StaticClass();
	PlayerControllerClass = AZoomiesPlayer::StaticClass();
	HUDClass = AHUD::StaticClass();
}

void AZoomiesGameMode::InitGame(const FString& MapName, const FString& Options, FString& ErrorMessage)
{
	Super::InitGame(MapName, Options, ErrorMessage);
	// Unreal deletes whatever falls 10 km below the origin. On a round Earth that is a normal place to be.
	GetWorldSettings()->bEnableWorldBoundsChecks = false;

	// Unreal's own warnings in red belong in the log, not in front of the player.
	GAreScreenMessagesEnabled = false;

	// Draw at two thirds and let Unreal's upscaler fill in: an M2 Pro has a very sharp screen to feed.
	if (IConsoleVariable* Scale = IConsoleManager::Get().FindConsoleVariable(TEXT("r.ScreenPercentage")))
	{
		Scale->Set(66.7f, ECVF_SetByGameSetting);
	}
}
