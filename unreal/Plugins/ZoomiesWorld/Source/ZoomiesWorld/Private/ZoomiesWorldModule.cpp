#include "HAL/IConsoleManager.h"
#include "Modules/ModuleManager.h"
#include "ZoomiesWorldLog.h"

DEFINE_LOG_CATEGORY(LogZoomiesWorld);

class FZoomiesWorldModule : public IModuleInterface
{
public:
	virtual void StartupModule() override
	{
#if WITH_EDITOR
		// The editor keeps large collision shapes on disk under a name that is the same for every mesh made while playing,
		// so the ground of one place would be found again under another.
		if (IConsoleVariable* const Least = IConsoleManager::Get().FindConsoleVariable(TEXT("p.BodySetupSkipDDCThreshold"))) Least->Set(MAX_int32, ECVF_SetByCode);
#endif
	}
};

IMPLEMENT_MODULE(FZoomiesWorldModule, ZoomiesWorld);
