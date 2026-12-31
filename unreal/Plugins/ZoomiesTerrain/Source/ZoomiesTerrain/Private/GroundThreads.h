#pragma once

#include "CoreMinimal.h"

/**
 * Threads of our own for making ground and photos. A tile takes many small steps of about 20 ms, and in the line that all
 * of Unreal shares, each of them waited half a second or more behind the homes.
 */
namespace GroundThreads
{
	/** From any thread. After Stop, and for what still waits then, nothing happens. */
	void Do(TUniqueFunction<void()> Work);
	void Start();
	void Stop();
}
