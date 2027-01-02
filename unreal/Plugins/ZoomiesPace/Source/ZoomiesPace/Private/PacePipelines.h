#pragma once

#include "CoreMinimal.h"
#include "Async/Future.h"
#include "PSOPrecache.h"
#include "RHI.h"
#include "RHIResources.h"
#include "UObject/StrongObjectPtr.h"

#include <atomic>

class FMaterialResource;
class FQueuedThreadPool;
class FVertexFactoryType;
class UMaterialInterface;
class UWorld;
struct FPSOPrecacheData;

/**
 * Makes ahead what a graphics chip needs before it can use a shader: a recipe for the chip, which Unreal calls a pipeline.
 * Metal takes 20 to 100 ms for each. Unreal can make them ahead, but not when a game is played from the editor, and this one
 * is: there each is made in the middle of the frame that first needs it. In number 8 that were some 200 in the first trip and fall.
 *
 * It makes them through the same functions as Unreal's renderer, on threads of its own. Metal keeps what it has made, so the
 * renderer finds it finished. Only for the game's thread, apart from what it says itself.
 */
class FPacePipelines
{
public:
	/** Nothing, after the game has stopped twice in the middle of this. */
	static TUniquePtr<FPacePipelines> Create(const UWorld& World);
	~FPacePipelines();
	FPacePipelines(const FPacePipelines&) = delete;
	FPacePipelines& operator=(const FPacePipelines&) = delete;

	/** Shaders of Unreal's own, which every picture needs: those that this computer has used before, and then those on the list that comes with the game. */
	void AddOwn();
	/** All materials of one of our plugins or of a folder in it, which load beside the game. bKeep: as long as the game runs, or until LetGo. */
	void AddMaterials(const FString& Where, bool bKeep);
	/** Everything that stands in this world already, the flyer above all, also if it isn't seen yet. Asks at once. */
	void AddWorld(UWorld& World);
	/** Forgets the materials that were not to be kept. Whoever draws with them has them by now. */
	void LetGo();

	/** Finds out what the materials need that have loaded. Not longer than that many seconds, or for one material. */
	void Collect(double Seconds);
	/** Asks the materials again: the first time some of their shaders weren't there, or the settings were others. bOnlyKept: not those that LetGo forgets. */
	void CollectAgain(bool bOnlyKept);

	/** Call it in every frame. Leaves the rest of the spare ones out as soon as memory is short. */
	void Watch();
	/** Call it again and again once nothing more is asked for: the work is over when the last one is made. */
	void Finish();

	/** What has to be made before he falls. */
	int32 GetLeft() const { return Loading + Waiting.Num() + Soon; }
	int32 GetMade() const { return Made; }
	int32 GetMaterials() const { return Materials.Num(); }
	/** Seconds that all threads together have worked. */
	double GetWork() const { return static_cast<double>(Work) * 1e-6; }

	/** How many pipelines each pass of the renderer got for our materials. */
	FString GetPasses() const;

	/** Writes down which of Unreal's own shaders this computer has used, for the next time. Beside the game. */
	void Remember();

private:
	FPacePipelines(const UWorld& World, bool bInSpare);

	struct FMaterial { TStrongObjectPtr<UMaterialInterface> Asset; bool bKeep = true; };

	/** One kind of mesh a material is drawn on, and how the corners of such meshes may lie in memory. */
	struct FDrawn { const FVertexFactoryType* Type; TArray<FVertexDeclarationElementList, TInlineAllocator<2>> Corners; };

	void Ask(const UMaterialInterface& Material);
	void Ask(const UMaterialInterface& Material, TConstArrayView<FDrawn> Ways, const FPSOPrecacheParams& Params);
	/** How many of them nobody had asked for before. */
	int32 Take(const TArray<FPSOPrecacheData>& Found, TConstArrayView<FVertexDeclarationElementList> Corners);
	bool Take(const FComputePipelineStateInitializer& What);
	bool Take(const FGraphicsPipelineStateInitializer& What, bool bSoon);
	void Make(TUniqueFunction<void()>&& How, bool bSoon);

	TUniquePtr<FQueuedThreadPool> Threads;
	FVertexDeclarationElementList Handmade, Ball;
	/** The map comes with baked light. */
	bool bBaked = false;
	TArray<FMaterial> Materials;
	/** Places in Materials. */
	TArray<int32> Waiting;
	TSet<uint64> Known;
	TMap<FString, int32> Passes;
	/** Names and numbers of shaders that were made only to be safe. */
	TSet<FString> Spare;
	bool bSpare = true, bMarked = true;
	int32 Loading = 0;
	/** In the making or in line for it: what he waits for, and what may come later. */
	std::atomic<int32> Soon = 0, Later = 0, Made = 0;
	std::atomic<int64> Work = 0;
	std::atomic<bool> bStop = false, bShort = false;
	TFuture<void> Remembering;
	TSharedRef<bool> Alive = MakeShared<bool>(true);

	/** Metal keeps its pipelines itself; other ways to draw keep them as long as someone holds them. */
	FCriticalSection KeptLock;
	TArray<TRefCountPtr<FRHIResource>> Kept;
};
