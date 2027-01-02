#pragma once

#include "CoreMinimal.h"
#include "../Core/Used.h"
#include "Async/Future.h"
#include "PipelineFileCache.h"
#include "UObject/WeakObjectPtr.h"

class FShaderType;
class UMaterialInterface;

/**
 * Writes down what the game has really drawn with, so that exactly this can be made ahead the next time: nobody has to guess any more
 * what Unreal will need over a place. Unreal tells of each new pipeline itself once it is asked to, with its shaders by their hash only.
 * Here they get names that mean the same on every computer and after every change of a material. Only for the game's thread.
 */
class FPaceRecord
{
public:
	FPaceRecord();
	~FPaceRecord();
	FPaceRecord(const FPaceRecord&) = delete;
	FPaceRecord& operator=(const FPaceRecord&) = delete;

	/** What was written down on this computer before the game began. */
	const std::vector<ZoomiesPace::FUsed>& GetHere() const { return Used; }
	/** What comes with the game, from flights elsewhere. */
	static std::vector<ZoomiesPace::FUsed> GetElsewhere();

	/** Call it every now and then: looks for the names, no longer than that many seconds, and writes the list when it has them all. */
	void Tick(double Seconds);
	/** Begins that work, if there is anything new. A shader that several materials share keeps the name that a list already has for it, or the list would grow each time. */
	void Save(const TMap<FShaderHash, ZoomiesPace::FShaderName>& Known);
	/** Does all of it at once, when the game ends. */
	void Finish(const TMap<FShaderHash, ZoomiesPace::FShaderName>& Known);

private:
	void Look(const UMaterialInterface& Material);
	void Look(FShaderType& Kind);
	void Write();

	FDelegateHandle Told;
	/** Seen since the last list was written. */
	TArray<FPipelineCacheFileFormatPSO> New;
	/** Shaders by their hash. Empty: nobody knows it yet. */
	TMap<FShaderHash, ZoomiesPace::FShaderName> Names;
	TSet<FShaderHash> Wanted;
	/** Where names are still looked for. */
	TArray<TWeakObjectPtr<UMaterialInterface>> Materials;
	TArray<FShaderType*> Kinds;
	TSet<const void*> Looked;
	std::vector<ZoomiesPace::FUsed> Used;
	TFuture<void> Writing;
	bool bLooking = false;
};
