#include "PacePipelines.h"

#include "../Core/Recipes.h"
#include "Algo/AnyOf.h"
#include "Async/Async.h"
#include "DynamicRHI.h"
#include "GlobalShader.h"
#include "GlobalShaderRequestRecord.h"
#include "HAL/FileManager.h"
#include "MaterialDomain.h"
#include "MaterialShared.h"
#include "Materials/Material.h"
#include "Materials/MaterialInterface.h"
#include "Misc/FileHelper.h"
#include "Misc/PackageName.h"
#include "Misc/Paths.h"
#include "Misc/QueuedThreadPool.h"
#include "PSOPrecache.h"
#include "PSOPrecacheMaterial.h"
#include "PipelineStateCache.h"
#include "RHIGlobals.h"
#include "SceneTexturesConfig.h"
#include "UObject/Package.h"
#include "UnrealEngine.h"
#include "VertexFactory.h"
#include "ZoomiesCoreLog.h"

#if PLATFORM_MAC
#include <objc/message.h>
#include <objc/runtime.h>
#endif

using namespace ZoomiesPace;

namespace
{
	/** The game itself needs about four cores, also behind the welcome screen. An M2 Pro has ten or more. */
	int32 ThreadCount() { return FMath::Clamp(FPlatformMisc::NumberOfCoresIncludingHyperthreads() - 4, 2, 6); }

	/** Metal makes only a few pipelines at a time, whoever asks, unless it is told to use all cores. Unreal doesn't tell it. */
	void AskMetalForMore()
	{
#if PLATFORM_MAC
		if (!IsMetalPlatform(GMaxRHIShaderPlatform)) return;
		void* const Device = GDynamicRHI->RHIGetNativeDevice();
		const SEL More = sel_registerName("setShouldMaximizeConcurrentCompilation:");
		if (!Device || !class_respondsToSelector(object_getClass((id)Device), More)) return;
		using FMessage = void (*)(void*, SEL, BOOL);
		reinterpret_cast<FMessage>(&objc_msgSend)(Device, More, YES);
#endif
	}

	/** Of one kind of shader, so many variants at most that nobody has asked for yet. */
	constexpr int32 MostSpare = 12;
	/** Gigabytes that stay free for the place he goes to: with less, none of those are made. */
	constexpr double Room = 3;

	/** Passes that Unreal would prepare for and that this game never draws: nobody asks for custom depth, and no lamp throws shadows. */
	const TCHAR* const NeverDrawn[] = { TEXT("CustomDepth"), TEXT("OnePassPointLight"), TEXT("WaterInfo"), TEXT("LandscapeGrass") };

	/** Everything that a pipeline is made from, held until it is made. */
	struct FParts
	{
		TArray<TRefCountPtr<FRHIResource>, TInlineAllocator<8>> All;
		void Hold(const FRHIResource* One) { if (One) All.Emplace(const_cast<FRHIResource*>(One)); }
	};

	std::vector<FRecipe> ReadList(const FString& Path)
	{
		FString Text;
		if (!FFileHelper::LoadFileToString(Text, *Path, FFileHelper::EHashOptions::None, FILEREAD_Silent)) return {};
		return ReadRecipes(TCHAR_TO_UTF8(*Text));
	}

	FString ListHere() { return FPaths::ProjectSavedDir() / TEXT("Pipelines/shaders.txt"); }
	FString ListOfOthers() { return FPaths::ProjectPluginsDir() / TEXT("ZoomiesPace/Resources/shaders.txt"); }
	/** Lies there while this is at work, and says how many starts in a row ended in the middle of it. */
	FString MarkHere() { return FPaths::ProjectSavedDir() / TEXT("Pipelines/unfinished.txt"); }
	FString NameOf(const FString& Type, int32 Number) { return FString::Printf(TEXT("%s,%d"), *Type, Number); }
}

TUniquePtr<FPacePipelines> FPacePipelines::Create()
{
	// Each of these is a shader that this computer may never have seen. Should one of them bring the game down, the next start must not do the same.
	FString Mark;
	FFileHelper::LoadFileToString(Mark, *MarkHere(), FFileHelper::EHashOptions::None, FILEREAD_Silent);
	const int32 Stopped = FCString::Atoi(*Mark);
	FFileHelper::SaveStringToFile(Stopped < 2 ? FString::FromInt(Stopped + 1) : TEXT("1"), *MarkHere());
	if (Stopped) UE_LOG(LogZoomies, Warning, TEXT("Smoothness: the game stopped while pipelines were made ahead. This time %s"), Stopped < 2 ? TEXT("without those that nobody has asked for yet") : TEXT("none are"));
	return Stopped < 2 ? TUniquePtr<FPacePipelines>(new FPacePipelines(Stopped == 0)) : nullptr;
}

void FPacePipelines::Watch()
{
	if (Later == 0 || bShort || FPlatformMemory::GetStats().AvailablePhysical > Room * (1 << 30)) return;
	bShort = true;
	UE_LOG(LogZoomies, Log, TEXT("Pipelines: memory is short, so %d that nobody has asked for yet are left out"), Later.load());
}

void FPacePipelines::Finish()
{
	if (!bMarked || Soon + Later > 0) return;
	bMarked = false;
	IFileManager::Get().Delete(*MarkHere(), false, false, true);
}

FPacePipelines::FPacePipelines(bool bInSpare)
	: bSpare(bInSpare)
{
	Threads.Reset(FQueuedThreadPool::Allocate());
	Threads->Create(ThreadCount(), 1024 * 1024, TPri_BelowNormal, TEXT("ZoomiesPipelines"));
	AskMetalForMore();
}

FPacePipelines::~FPacePipelines()
{
	*Alive = false;
	bStop = true;
	// Waits for the few in the making. Those in line behind them do nothing any more.
	while (Soon + Later > 0) FPlatformProcess::Sleep(.002f);
	if (Remembering.IsValid()) Remembering.Wait();
	Threads->Destroy();
	Finish();
}

void FPacePipelines::Make(TUniqueFunction<void()>&& How, bool bSoon)
{
	std::atomic<int32>& Left = bSoon ? Soon : Later;
	++Left;
	AsyncPool(*Threads, [this, &Left, bSoon, How = MoveTemp(How)]() mutable
	{
		if (!bStop && (bSoon || !bShort))
		{
			const double From = FPlatformTime::Seconds();
			How();
			Work += static_cast<int64>((FPlatformTime::Seconds() - From) * 1e6);
			++Made;
		}
		// What it holds goes first: nothing of it may outlive this object.
		How = nullptr;
		--Left;
	}, nullptr, bSoon ? EQueuedWorkPriority::Normal : EQueuedWorkPriority::Low);
}

void FPacePipelines::AddOwn()
{
	const double From = FPlatformTime::Seconds();
	const std::vector<FRecipe> Here = ReadList(ListHere()), List = JoinRecipes(Here, ReadList(ListOfOthers()));
	const EShaderPlatform Platform = GMaxRHIShaderPlatform;
	const FGlobalShaderMap* const Map = GetGlobalShaderMap(Platform);
	if (!Map) return;
	FPlatformTypeLayoutParameters Layout;
	Layout.InitializeForCurrent();
	const EShaderPermutationFlags Flags = GetShaderPermutationFlags(Layout);
	// Looking them up is not using them: otherwise Unreal's own record of what was used would be worth nothing.
	UE_GLOBAL_SHADER_REQUEST_SUPPRESS_SCOPE();

	const auto Add = [&](FGlobalShaderType* Type, int32 Number, bool bSoon)
	{
		const TShaderRef<FShader> Shader = Map->GetShader(Type, Number);
		if (!Shader.IsValid()) return false;
		Make([this, Shader]
		{
			// Not every shader that there is must work on this computer.
			FRHIComputeShader* const Ready = static_cast<FRHIComputeShader*>(Shader.GetRHIShaderBase(SF_Compute, false));
			if (!Ready) return;
			FParts Parts;
			Parts.Hold(Ready);
			const FComputePipelineStateRHIRef Done = RHICreateComputePipelineState(FComputePipelineStateInitializer(Ready, Shader.GetSpecializationConstants()));
			FScopeLock Lock(&KeptLock);
			if (Done) Kept.Emplace(Done.GetReference());
		}, bSoon);
		return true;
	};

	TMap<FGlobalShaderType*, TSet<int32>> Asked;
	int32 Strange = 0, Listed = 0, More = 0;
	for (const FRecipe& One : List)
	{
		FShaderType* const Any = FShaderType::GetShaderTypeByName(UTF8_TO_TCHAR(One.Name.c_str()));
		FGlobalShaderType* const Type = Any ? Any->GetGlobalShaderType() : nullptr;
		// The list comes from a computer that draws in another way, so some on it mean nothing here.
		if (!Type || Type->GetFrequency() != SF_Compute || One.Number >= Type->GetPermutationCount() || !Type->ShouldCompilePermutation(Platform, One.Number, Flags) || !Add(Type, One.Number, true)) { ++Strange; continue; }
		Asked.FindOrAdd(Type).Add(One.Number);
		++Listed;
	}
	// Here another variant of the same shader may be the one in use. Unreal knows which ones its settings allow.
	// Only until the first flight here has written down which ones those are: each one takes memory too.
	if (bSpare && Here.empty()) for (const TPair<FGlobalShaderType*, TSet<int32>>& One : Asked)
	{
		int32 Some = 0;
		for (int32 Number = 0; Number < One.Key->GetPermutationCount() && Some < MostSpare; ++Number)
		{
			if (One.Value.Contains(Number) || !One.Key->ShouldCompilePermutation(Platform, Number, Flags)) continue;
			if (One.Key->ShouldPrecachePermutation(Platform, Number, Flags) != EShaderPermutationPrecacheRequest::Precached) continue;
			if (!Add(One.Key, Number, false)) continue;
			Spare.Add(NameOf(One.Key->GetName(), Number));
			++Some;
		}
		More += Some;
	}
	UE_LOG(LogZoomies, Log, TEXT("Pipelines: %d of Unreal's own are on the list, %d from the last time here. %d others mean nothing on this computer, and %d variants come later to be safe. %.0f ms to look them up"),
		Listed, static_cast<int32>(Here.size()), Strange, More, (FPlatformTime::Seconds() - From) * 1000);

	// The few that are made of two shaders and that Unreal can name by itself: lights, fog, text.
	FSceneTexturesConfigInitSettings Settings;
	Settings.FeatureLevel = GMaxRHIFeatureLevel;
	FSceneTexturesConfig Textures;
	Textures.Init(Settings);
	TArray<FPSOPrecacheData> Found;
	for (int32 I = 0; I < static_cast<int32>(FGlobalPSOCollectorManager::MaxPSOCollectorCount); ++I)
	{
		if (const GlobalPSOCollectorFunction Name = FGlobalPSOCollectorManager::GetCollectFunction(I)) Name(Textures, I, Found);
	}
	Take(Found);
}

void FPacePipelines::AddMaterials(const FString& Where, bool bKeep)
{
	FString Folder;
	if (!FPackageName::TryConvertLongPackageNameToFilename(TEXT("/") + Where + TEXT("/"), Folder)) return;
	TArray<FString> Files;
	IFileManager::Get().FindFilesRecursive(Files, *Folder, TEXT("M_*.uasset"), true, false);
	for (const FString& File : Files)
	{
		FString Package;
		// Each model of the test area may have materials of its own there. They differ from the ones they come from in pictures only.
		if (File.Contains(TEXT("/Models/")) || !FPackageName::TryConvertFilenameToLongPackageName(File, Package)) continue;
		++Loading;
		LoadPackageAsync(Package, FLoadPackageAsyncDelegate::CreateLambda([this, bKeep, Living = TWeakPtr<bool>(Alive)](const FName& Name, UPackage* Loaded, EAsyncLoadingResult::Type)
		{
			if (!Living.IsValid()) return;
			--Loading;
			UMaterialInterface* const Asset = Loaded ? FindObject<UMaterialInterface>(Loaded, *FPackageName::GetShortName(Name)) : nullptr;
			if (!Asset) return;
			Waiting.Add(Materials.Num());
			Materials.Add({ TStrongObjectPtr<UMaterialInterface>(Asset), bKeep });
		}));
	}
}

void FPacePipelines::LetGo()
{
	// Their places stay, because others stand in Waiting by theirs.
	for (FMaterial& One : Materials) if (!One.bKeep) One.Asset.Reset();
}

void FPacePipelines::CollectAgain(bool bOnlyKept)
{
	Waiting.Reset();
	// From the back, because the last of Waiting comes first.
	for (int32 I = Materials.Num() - 1; I >= 0; --I) if (Materials[I].Asset && (Materials[I].bKeep || !bOnlyKept)) Waiting.Add(I);
}

void FPacePipelines::Collect(double Seconds)
{
	const double Until = FPlatformTime::Seconds() + Seconds;
	while (!Waiting.IsEmpty())
	{
		if (const UMaterialInterface* const Asset = Materials[Waiting.Pop(EAllowShrinking::No)].Asset.Get()) Ask(*Asset);
		if (FPlatformTime::Seconds() > Until) return;
	}
}

/** Goes through everything that Unreal could draw with this material, the way its own preparing does in a game without the editor. */
void FPacePipelines::Ask(const UMaterialInterface& Material)
{
	const FMaterialResource* const Resource = Material.GetMaterialResource(GMaxRHIShaderPlatform, GetCachedScalabilityCVars().MaterialQualityLevel);
	const UMaterial* const Base = Material.GetMaterial();
	// A shader that isn't there yet is asked for by this, and Unreal makes it.
	if (!Resource || !Base || !Resource->GetGameThreadShaderMap() || Resource->IsUIMaterial()) return;

	// What it will be drawn on. The test area is all Nanite, as far as Nanite can draw it.
	TArray<const TCHAR*, TInlineAllocator<3>> Ways;
	const bool bThrough = IsTranslucentBlendMode(*Resource);
	if (Base->GetUsageByFlag(MATUSAGE_Nanite) && !bThrough) Ways.Add(TEXT("FNaniteVertexFactory"));
	else
	{
		if (Base->GetUsageByFlag(MATUSAGE_InstancedStaticMeshes)) Ways.Add(TEXT("FInstancedStaticMeshVertexFactory"));
		Ways.Add(TEXT("FLocalVertexFactory"));
	}

	FPSOPrecacheParams Params;
	Params.SetMobility(EComponentMobility::Movable);
	Params.bStaticLighting = false;
	Params.bCastShadow = !bThrough;
	// Plants that sway do so only close by, and further off they are drawn another way.
	Params.bAnyMaterialHasWorldPositionOffset = Params.bHasWPODistance = Material.IsUsingWorldPositionOffset_Concurrent(GMaxRHIShaderPlatform);

	FSceneTexturesConfigInitSettings Settings;
	Settings.FeatureLevel = GMaxRHIFeatureLevel;
	FSceneTexturesConfig Textures;
	Textures.Init(Settings);
	const EShadingPath Path = GetFeatureLevelShadingPath(GMaxRHIFeatureLevel);
	for (const TCHAR* const Way : Ways)
	{
		const FVertexFactoryType* const Type = FVertexFactoryType::GetVFByName(Way);
		if (!Type || !Type->SupportsPSOPrecaching()) continue;
		for (int32 I = 0; I < static_cast<int32>(FPSOCollectorCreateManager::MaxPSOCollectorCount); ++I)
		{
			const PSOCollectorCreateFunction Create = FPSOCollectorCreateManager::GetCreateFunction(Path, I);
			if (!Create) continue;
			const FString Pass = FPSOCollectorCreateManager::GetName(Path, I);
			if (Algo::AnyOf(NeverDrawn, [&](const TCHAR* const One) { return Pass.Contains(One); })) continue;
			const TUniquePtr<IPSOCollector> Collector(Create(GMaxRHIFeatureLevel));
			if (!Collector) continue;
			TArray<FPSOPrecacheData> Found;
			Collector->CollectPSOInitializers(Textures, *Resource, FPSOPrecacheVertexFactoryData(Type), Params, Found);
			if (const int32 New = Take(Found)) Passes.FindOrAdd(Pass) += New;
		}
	}
}

FString FPacePipelines::GetPasses() const
{
	TMap<FString, int32> Sorted = Passes;
	Sorted.ValueSort([](int32 A, int32 B) { return A > B; });
	FString All;
	for (const TPair<FString, int32>& One : Sorted) All += FString::Printf(TEXT("%s%s %d"), All.IsEmpty() ? TEXT("") : TEXT(", "), *One.Key, One.Value);
	return All;
}

int32 FPacePipelines::Take(const TArray<FPSOPrecacheData>& Found)
{
	int32 New = 0;
	for (const FPSOPrecacheData& One : Found)
	{
		FParts Parts;
		if (One.Type == FPSOPrecacheData::EType::Compute)
		{
			const FComputePipelineStateInitializer& What = One.ComputeInitializer;
			if (!What.ComputeShader) continue;
			bool bKnown = false;
			Known.Add(HashCombineFast(PointerHash(What.ComputeShader), GetTypeHash(What.SpecializationConstants)), &bKnown);
			if (bKnown) continue;
			++New;
			Parts.Hold(What.ComputeShader);
			Make([this, What, Parts = MoveTemp(Parts)]
			{
				const FComputePipelineStateRHIRef Done = RHICreateComputePipelineState(What);
				FScopeLock Lock(&KeptLock);
				if (Done) Kept.Emplace(Done.GetReference());
			}, true);
			continue;
		}
		const FGraphicsPipelineStateInitializer& What = One.GraphicsPSOInitializer;
		const FBoundShaderStateInput& Shaders = What.BoundShaderState;
		// The same that Unreal looks at before it hands one on.
		if (Shaders.GetMeshShader() ? !GRHISupportsMeshShadersTier0 : !Shaders.VertexShaderRHI || !Shaders.VertexDeclarationRHI) continue;
		bool bKnown = false;
		Known.Add(RHIComputePrecachePSOHash(What), &bKnown);
		if (bKnown) continue;
		++New;
		Parts.Hold(Shaders.VertexDeclarationRHI);
		Parts.Hold(Shaders.VertexShaderRHI);
		Parts.Hold(Shaders.PixelShaderRHI);
		Parts.Hold(Shaders.GetMeshShader());
		Parts.Hold(Shaders.GetAmplificationShader());
		Parts.Hold(Shaders.GetGeometryShader());
		Parts.Hold(What.BlendState);
		Parts.Hold(What.RasterizerState);
		Parts.Hold(What.DepthStencilState);
		Make([this, What, Parts = MoveTemp(Parts)]
		{
			const FGraphicsPipelineStateRHIRef Done = RHICreateGraphicsPipelineState(What);
			FScopeLock Lock(&KeptLock);
			if (Done) Kept.Emplace(Done.GetReference());
		}, One.bRequired);
	}
	return New;
}

void FPacePipelines::Remember()
{
	if (Remembering.IsValid() && !Remembering.IsReady()) return;
	Remembering = Async(EAsyncExecution::Thread, [Spare = Spare]
	{
		const FGlobalShaderMap* const Map = GetGlobalShaderMap(GMaxRHIShaderPlatform);
		if (!Map) return;
		FPlatformTypeLayoutParameters Layout;
		Layout.InitializeForCurrent();
		const EShaderPermutationFlags Flags = GetShaderPermutationFlags(Layout);
		UE_GLOBAL_SHADER_REQUEST_SUPPRESS_SCOPE();
		std::vector<FRecipe> Used;
		for (TLinkedList<FShaderType*>::TIterator One(FShaderType::GetTypeList()); One; One.Next())
		{
			FGlobalShaderType* const Type = One->GetGlobalShaderType();
			if (!Type || Type->GetFrequency() != SF_Compute) continue;
			for (int32 Number = 0; Number < Type->GetPermutationCount(); ++Number)
			{
				if (!Type->ShouldCompilePermutation(GMaxRHIShaderPlatform, Number, Flags)) continue;
				const TShaderRef<FShader> Shader = Map->GetShader(Type, Number);
				if (!Shader.IsValid() || !Shader.GetResource() || !Shader.GetResource()->HasShader(Shader->GetResourceIndex())) continue;
				if (!Spare.Contains(NameOf(Type->GetName(), Number))) Used.push_back({ TCHAR_TO_UTF8(Type->GetName()), Number });
			}
		}
		if (Used == ReadList(ListHere())) return;
		FFileHelper::SaveStringToFile(FString(UTF8_TO_TCHAR(WriteRecipes(Used).c_str())), *ListHere(), FFileHelper::EEncodingOptions::ForceUTF8WithoutBOM);
	});
}
