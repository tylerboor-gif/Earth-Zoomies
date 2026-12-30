#pragma once

#include "CoreMinimal.h"

/**
 * The player's own Google Maps key. It lives in a private file in their settings folder, the
 * same one the browser game's Mac app uses. It is never logged, never shown and sent only to Google.
 */
namespace GoogleKey
{
	bool LooksRight(const FString& Key);
	/** Empty when there is none. */
	FString Load();
	bool Save(const FString& Key);
	bool Remove();
}
