#include "HomeThreads.h"
#include "Modules/ModuleManager.h"
#include "ZoomiesWorldLog.h"

DEFINE_LOG_CATEGORY(LogZoomiesWorld);

class FZoomiesWorldModule : public FDefaultModuleImpl
{
	virtual void StartupModule() override { HomeThreads::Start(); }
	virtual void ShutdownModule() override { HomeThreads::Stop(); }
};

IMPLEMENT_MODULE(FZoomiesWorldModule, ZoomiesWorld);
