#pragma once

#include "CoreMinimal.h"

/** The file that a player sends back, send-this.txt: how smooth it was and what went wrong, without keys and exact places. */
namespace ZoomiesReport
{
	/** Only a game that start.sh installed can write it. */
	ZOOMIESCORE_API bool CanShow();
	/** Writes it as of now and shows it in Finder. Takes some seconds, in the background. */
	ZOOMIESCORE_API void Show();
}
