#pragma once

#include "CoreMinimal.h"

/**
 * Names a piece of work on the game thread, so that the log can say what a freeze was made of:
 *     FZoomiesWork Doing(TEXT("homes: meshes"));
 * The time until the end of the block counts, without that of named work inside it. It costs two looks at the clock, so
 * use it for what can be felt, not in inner loops. The log goes to other people: never put a place into the name.
 */
class ZOOMIESCORE_API FZoomiesWork
{
public:
	struct FDone { const TCHAR* Name = nullptr; double Milliseconds = 0; int32 Times = 0; };

	/** Name has to live as long as the game, like a TEXT("..."). */
	explicit FZoomiesWork(const TCHAR* InName);
	~FZoomiesWork();
	FZoomiesWork(const FZoomiesWork&) = delete;
	FZoomiesWork& operator=(const FZoomiesWork&) = delete;

	/** What was done since the last call. Only for ZoomiesPace, which asks once a frame. */
	static TArray<FDone> Take();

private:
	const TCHAR* Name;
	FZoomiesWork* Around = nullptr;
	double Began = 0, Inside = 0;
};
