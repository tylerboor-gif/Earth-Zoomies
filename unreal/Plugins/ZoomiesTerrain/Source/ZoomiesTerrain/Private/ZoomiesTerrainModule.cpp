#include "GroundThreads.h"
#include "Modules/ModuleManager.h"
#include "ZoomiesTerrainLog.h"

DEFINE_LOG_CATEGORY(LogZoomiesTerrain);

class FZoomiesTerrainModule final : public IModuleInterface
{
public:
	virtual void StartupModule() override { GroundThreads::Start(); }
	virtual void ShutdownModule() override { GroundThreads::Stop(); }
};

IMPLEMENT_MODULE(FZoomiesTerrainModule, ZoomiesTerrain);
