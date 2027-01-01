#pragma once

#include "CoreMinimal.h"
#include "Misc/QueuedThreadPool.h"
#include "Misc/IQueuedWork.h"

/**
 * Threads for the meshes and photographs of the homes. In the editor all of Unreal's own work, Cesium's and the music's
 * stands in one line, a few jobs at a time: a new place waited half a minute in it. Here the urgent work goes first.
 */
namespace HomeThreads
{
	void Start();
	/** Waits for what is running and drops the rest. */
	void Stop();
	/** Runs work on one of the threads. Drops it when they have stopped. */
	void Do(EQueuedWorkPriority Priority, TUniqueFunction<void()> Work);
}
