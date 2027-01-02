#pragma once

#include "CoreMinimal.h"
#include "../Core/Used.h"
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
	/**
	 * Everything that the game has drawn with before, on this computer and elsewhere: see FPaceRecord. Loads the materials it needs.
	 * Nobody has to guess any more what the materials need that were drawn here. What the others need is made too, but he doesn't wait for it.
	 */
	void AddUsed(const std::vector<ZoomiesPace::FUsed>& Here, const std::vector<ZoomiesPace::FUsed>& Elsewhere);
	/** All materials of one of our plugins, which load beside the game, and with them everything that Unreal could draw with them. bKeep: as long as the game runs, or until LetGo. */
	void AddMaterials(const FString& Where, bool bKeep);
	/** Everything that stands in this world already, the flyer above all, also if it isn't seen yet. Asks at once. */
	void AddWorld(UWorld& World);
	/** Forgets the materials that were not to be kept, apart from those that still wait for a shader. Whoever draws with them has them by now. */
	void LetGo();

	/** Finds out what the materials need that have loaded. Not longer than that many seconds, or for one material. */
	void Collect(double Seconds);
	/**
	 * Only the part of it for what the game has drawn with before. Some of the shaders for that may still be in the making, for minutes
	 * after the game or its materials have changed. Call it in every frame, also in flight: it looks for them again once a second.
	 */
	void CollectUsed(double Seconds);
	/** So many of those still have no shader. */
	int32 GetAbsent() const { return Ready.Num() + Again.Num(); }
	/** Asks the materials again: the first time some of their shaders weren't there, or the settings were others. bOnlyKept: not those that LetGo forgets. */
	void CollectAgain(bool bOnlyKept);

	/** Call it in every frame. Leaves the rest of the spare ones out as soon as memory is short. */
	void Watch();
	/** Call it again and again once nothing more is asked for: the work is over when the last one is made. */
	void Finish();

	/** What has to be made before he falls. */
	int32 GetLeft() const { return Loading + Ready.Num() + (Drawn.IsEmpty() ? Waiting.Num() : 0) + Soon; }
	/** What has become of everything that the game has drawn with before, in words for the log. */
	FString GetUsed() const;
	/** The names under which the lists know the shaders that were found so far. */
	const TMap<FShaderHash, ZoomiesPace::FShaderName>& GetNames() const { return Names; }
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

	struct FMaterial { TStrongObjectPtr<UMaterialInterface> Asset; bool bKeep = true, bAsk = false; };

	/** One kind of mesh a material is drawn on, and how the corners of such meshes may lie in memory. */
	struct FDrawn { const FVertexFactoryType* Type; TArray<FVertexDeclarationElementList, TInlineAllocator<2>> Corners; };

	/** Loads a material beside the game, and then asks it, and everything that waits for it. */
	void Load(const FString& Package, bool bKeep, bool bAsk);
	/** Makes one that the game has drawn with before. False: one of its shaders isn't there yet, and is asked for by this. */
	bool MakeAgain(const ZoomiesPace::FUsed& One, bool bSoon);
	FRHIShader* Find(const ZoomiesPace::FUsed& One, int32 Which, EShaderFrequency& Frequency, bool& bLater) const;
	TMap<FShaderHash, ZoomiesPace::FShaderName> Names;
	/** Shaders of materials that Unreal hasn't got yet. */
	TSet<FString> Absent;

	void Ask(const UMaterialInterface& Material);
	void Ask(const UMaterialInterface& Material, TConstArrayView<FDrawn> Ways, const FPSOPrecacheParams& Params);
	/** How many of them nobody had asked for before. */
	int32 Take(const TArray<FPSOPrecacheData>& Found, TConstArrayView<FVertexDeclarationElementList> Corners);
	bool Take(const FComputePipelineStateInitializer& What, bool bSoon);
	bool Take(const FGraphicsPipelineStateInitializer& What, bool bSoon);
	void Make(TUniqueFunction<void()>&& How, bool bSoon);

	TUniquePtr<FQueuedThreadPool> Threads;
	FVertexDeclarationElementList Handmade, Ball;
	/** The map comes with baked light. */
	bool bBaked = false;
	TArray<FMaterial> Materials;
	/** Places in Materials. */
	TArray<int32> Waiting;
	/** Packages that were loaded, each with its place in Materials. */
	TMap<FString, int32> Packages;

	/** What the game has drawn with before. For each, how many of its materials are still loading. */
	std::vector<ZoomiesPace::FUsed> Used;
	/** He waits for so many of them, from the first: those of this computer, or before its first flight all. */
	int32 UsedSoon = 0;
	TArray<int32> Missing;
	/** Places in Used: those that wait for a material, those that can be made, and those whose shaders weren't there at the first look. */
	TMultiMap<FString, int32> WaitFor;
	TArray<int32> Ready, Again;
	/** When to look for the shaders of Again the next time. */
	double AgainAt = 0;
	/** So many were made, were there already under another name, or mean nothing on this computer. */
	int32 UsedAgain = 0, Twice = 0, Strange = 0;
	/** Packages of the materials that were drawn on this computer before. Empty: it is the first start. */
	TSet<FString> Drawn;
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
