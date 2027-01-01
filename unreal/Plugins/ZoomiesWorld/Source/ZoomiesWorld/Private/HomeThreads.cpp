#include "HomeThreads.h"

#include "HAL/PlatformMisc.h"
#include "Misc/QueuedThreadPool.h"
#include "Misc/ScopeLock.h"

namespace
{
	FCriticalSection Door;
	TUniquePtr<FQueuedThreadPool> Hands;

	class FHomeWork final : public IQueuedWork
	{
	public:
		explicit FHomeWork(TUniqueFunction<void()> InWork) : Work(MoveTemp(InWork)) {}
		virtual void DoThreadedWork() override { Work(); delete this; }
		virtual void Abandon() override { delete this; }

	private:
		TUniqueFunction<void()> Work;
	};
}

void HomeThreads::Start()
{
	FScopeLock Hold(&Door);
	if (Hands) return;
	Hands.Reset(FQueuedThreadPool::Allocate());
	const uint32 Threads = FMath::Clamp(FPlatformMisc::NumberOfCores() / 2, 2, 6);
	if (!Hands->Create(Threads, 1024 * 1024, TPri_SlightlyBelowNormal, TEXT("ZoomiesHomes"))) Hands.Reset();
}

void HomeThreads::Stop()
{
	TUniquePtr<FQueuedThreadPool> Gone;
	{
		FScopeLock Hold(&Door);
		Gone = MoveTemp(Hands);
	}
	// Outside the lock: work that is still running may want to add more.
	if (Gone) Gone->Destroy();
}

void HomeThreads::Do(EQueuedWorkPriority Priority, TUniqueFunction<void()> Work)
{
	FScopeLock Hold(&Door);
	if (Hands) Hands->AddQueuedWork(new FHomeWork(MoveTemp(Work)), Priority);
}
