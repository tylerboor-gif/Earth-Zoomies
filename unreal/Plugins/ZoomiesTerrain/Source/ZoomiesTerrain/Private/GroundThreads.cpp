#include "GroundThreads.h"

#include "HAL/PlatformMisc.h"
#include "Misc/IQueuedWork.h"
#include "Misc/QueuedThreadPool.h"
#include "Misc/ScopeLock.h"

namespace
{
	FCriticalSection Lock;
	TUniquePtr<FQueuedThreadPool> Pool;

	class FGroundWork final : public IQueuedWork
	{
	public:
		explicit FGroundWork(TUniqueFunction<void()> InWork) : Work(MoveTemp(InWork)) {}
		virtual void DoThreadedWork() override { Work(); delete this; }
		virtual void Abandon() override { delete this; }

	private:
		TUniqueFunction<void()> Work;
	};
}

void GroundThreads::Start()
{
	FScopeLock Hold(&Lock);
	if (Pool) return;
	Pool.Reset(FQueuedThreadPool::Allocate());
	// Before the homes, whose threads run slightly below normal: the town floats in the air until the land around it is there.
	const uint32 Threads = FMath::Clamp(FPlatformMisc::NumberOfCores() / 2, 2, 6);
	if (!Pool->Create(Threads, 256 * 1024, TPri_Normal, TEXT("ZoomiesGround"))) Pool.Reset();
}

void GroundThreads::Stop()
{
	TUniquePtr<FQueuedThreadPool> Gone;
	{
		FScopeLock Hold(&Lock);
		Gone = MoveTemp(Pool);
	}
	// Outside the lock: work that is still running may want to add more.
	if (Gone) Gone->Destroy();
}

void GroundThreads::Do(TUniqueFunction<void()> Work)
{
	FScopeLock Hold(&Lock);
	if (Pool) Pool->AddQueuedWork(new FGroundWork(MoveTemp(Work)));
}
