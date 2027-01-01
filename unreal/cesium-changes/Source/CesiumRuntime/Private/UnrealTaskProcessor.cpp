// Copyright 2020-2026 CesiumGS, Inc. and Contributors
// Changed for Earth Zoomies: the tiles are worked on by threads of their own. Unreal's own threads take what the game
// thread and they themselves have asked for first, and Cesium asks from elsewhere: behind a new place's homes its tiles
// stood in line for up to 20 seconds.

#include "UnrealTaskProcessor.h"
#include "Async/Async.h"
#include "HAL/PlatformMisc.h"
#include "Misc/CoreDelegates.h"
#include "Misc/IQueuedWork.h"
#include "Misc/QueuedThreadPool.h"
#include "Misc/ScopeLock.h"

namespace EarthThreads {
namespace {
FCriticalSection Door;
FQueuedThreadPool* Hands = nullptr;
bool bClosed = false;

void HandToUnreal(std::function<void()>&& f) {
  AsyncTask(
      ENamedThreads::Type::AnyBackgroundThreadNormalTask,
      [f = std::move(f)]() {
        TRACE_CPUPROFILER_EVENT_SCOPE(Cesium::AsyncTask)
        f();
      });
}

class FTileWork final : public IQueuedWork {
public:
  explicit FTileWork(std::function<void()>&& InWork) : Work(std::move(InWork)) {}
  virtual void DoThreadedWork() override {
    {
      TRACE_CPUPROFILER_EVENT_SCOPE(Cesium::AsyncTask)
      Work();
    }
    delete this;
  }
  virtual void Abandon() override {
    HandToUnreal(std::move(Work));
    delete this;
  }

private:
  std::function<void()> Work;
};

// Before Unreal takes its modules down. What still waits goes to Unreal's threads, so that nothing waits for it forever.
void Close() {
  FQueuedThreadPool* Gone = nullptr;
  {
    FScopeLock Hold(&Door);
    bClosed = true;
    Swap(Gone, Hands);
  }
  if (Gone) {
    Gone->Destroy();
    delete Gone;
  }
}
} // namespace

void Do(std::function<void()>&& f) {
  {
    FScopeLock Hold(&Door);
    if (!Hands && !bClosed) {
      FCoreDelegates::OnEnginePreExit.AddStatic(&Close);
      Hands = FQueuedThreadPool::Allocate();
      const uint32 Threads =
          FMath::Clamp(FPlatformMisc::NumberOfCores() / 3, 2, 4);
      if (!Hands->Create(Threads, 1024 * 1024, TPri_SlightlyBelowNormal, TEXT("CesiumTiles"))) {
        delete Hands;
        Hands = nullptr;
        bClosed = true;
      }
    }
    if (Hands) {
      Hands->AddQueuedWork(new FTileWork(std::move(f)));
      return;
    }
  }
  HandToUnreal(std::move(f));
}
} // namespace EarthThreads

void UnrealTaskProcessor::startTask(std::function<void()> f) {
  EarthThreads::Do(std::move(f));
}
