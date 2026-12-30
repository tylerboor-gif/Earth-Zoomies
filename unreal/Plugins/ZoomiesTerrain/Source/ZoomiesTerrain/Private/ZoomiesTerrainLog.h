#pragma once

#include "Logging/LogMacros.h"

/** Never tell it a tile's number or a coordinate: players send this log to others, and it would say where they live. */
DECLARE_LOG_CATEGORY_EXTERN(LogZoomiesTerrain, Log, All);
