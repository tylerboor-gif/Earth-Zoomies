#include "PacePipelines.h"

#include "../Core/Recipes.h"
#include "Algo/AnyOf.h"
#include "Async/Async.h"
#include "Components/StaticMeshComponent.h"
#include "DynamicRHI.h"
#include "Engine/Level.h"
#include "Engine/StaticMesh.h"
#include "EngineUtils.h"
#include "GlobalShader.h"
#include "GlobalShaderRequestRecord.h"
#include "HAL/FileManager.h"
#include "LocalVertexFactory.h"
#include "MaterialDomain.h"
#include "MaterialShaderType.h"
#include "MaterialShared.h"
#include "Materials/Material.h"
#include "Materials/MaterialInterface.h"
#include "Misc/FileHelper.h"
#include "Misc/PackageName.h"
#include "Misc/Paths.h"
#include "Misc/QueuedThreadPool.h"
#include "PSOPrecache.h"
#include "PSOPrecacheMaterial.h"
#include "PipelineFileCache.h"
#include "PipelineStateCache.h"
#include "PrecomputedVolumetricLightmap.h"
#include "RHIGlobals.h"
#include "RenderUtils.h"
#include "SceneTexturesConfig.h"
#include "StaticMeshResources.h"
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

	/** More than all places and looks together have needed. Each takes some memory. */
	constexpr size_t MostUsed = 3000;

	/** Passes that Unreal would prepare for and that this game never draws: nobody asks for custom depth, and no lamp throws shadows. */
	const TCHAR* const NeverDrawn[] = { TEXT("CustomDepth"), TEXT("OnePassPointLight"), TEXT("WaterInfo"), TEXT("LandscapeGrass") };

	/** Everything that a pipeline is made from, held until it is made. */
	struct FParts
	{
		TArray<TRefCountPtr<FRHIResource>, TInlineAllocator<8>> All;
		void Hold(const FRHIResource* One) { if (One) All.Emplace(const_cast<FRHIResource*>(One)); }
	};

	/**
	 * How the corners of a mesh lie in memory belongs to a pipeline, for Metal down to the bytes from one corner to the next.
	 * Unreal prepares for fewer parts than its editor's program draws with, and leaves those distances out. So what it has
	 * prepared would fit nothing. These are the true ones.
	 */
	FVertexDeclarationElementList CornersOf(const FStaticMeshVertexBuffers& Buffers, int32 LightMap)
	{
		FLocalVertexFactory::FDataType Data;
		Buffers.InitComponentVF(nullptr, LightMap, false, Data);
		FVertexDeclarationElementList All;
		FLocalVertexFactory::GetVertexElements(GMaxRHIFeatureLevel, EVertexInputStreamType::Default, true, Data, All);
		return All;
	}

	/** Two coordinates for each corner. In full and with colours: what homes and rubble are made of. In half and without: Unreal's own ball, which many things here are. */
	FVertexDeclarationElementList CornersLike(bool bMade)
	{
		FStaticMeshVertexBuffers One;
		One.PositionVertexBuffer.Init(1);
		One.StaticMeshVertexBuffer.SetUseFullPrecisionUVs(bMade);
		One.StaticMeshVertexBuffer.Init(1, 2);
		if (bMade) One.ColorVertexBuffer.Init(1);
		return CornersOf(One, bMade ? 0 : 1);
	}

	/** Bytes from one corner to the next where a mesh is drawn with its places only, or with those and the way each corner faces. */
	void SetDistances(FVertexDeclarationElementList& All)
	{
		for (FVertexElement& One : All) if (!One.bUseInstanceIndex) One.Stride = One.AttributeIndex == 0 ? sizeof(FVector3f) : 2 * sizeof(FPackedNormal);
	}

	/**
	 * Unreal has shaders for each kind of light that can be baked into a map, and only the map says which it draws with. We bake none,
	 * but the empty map the game runs in comes with some, and for that everything lit is drawn with other shaders than Unreal prepares for.
	 * Puts the true one in the place of the one it has prepared for. False: it isn't there yet, and is asked for by this.
	 */
	template<class T> bool SetBakedLight(const FMaterial& Material, const FVertexFactoryType* Type, const TMap<FShaderId, TShaderRef<FShader>>& All, T*& Shader)
	{
		const TCHAR* const None = TEXT("FNoLightMapPolicy");
		if (!Shader) return true;
		for (const TPair<FShaderId, TShaderRef<FShader>>& One : All)
		{
			const FString Name = One.Key.Type->GetName();
			if (!Name.Contains(None) || Material.GetGameThreadShaderMap()->GetResource()->GetShaderHash(One.Value->GetResourceIndex()) != Shader->GetHash()) continue;
			const FShaderType* const True = FShaderType::GetShaderTypeByName(*Name.Replace(None, TEXT("FPrecomputedVolumetricLightmapLightingPolicy")));
			if (!True) return false;
			FMaterialShaderTypes Wanted;
			Wanted.AddShaderType(True, One.Key.PermutationId);
			FMaterialShaders Found;
			TShaderRef<FShader> Lit;
			if (!Material.TryGetShaders(Wanted, Type, Found) || !Found.TryGetShader(True->GetFrequency(), Lit) || !Lit.IsValid()) return false;
			Shader = static_cast<T*>(Lit.GetRHIShaderBase(True->GetFrequency()));
			return Shader != nullptr;
		}
		return true;
	}

	/** What a pipeline only points at: held by this until it is made. */
	struct FState
	{
		FVertexDeclarationElementList Corners;
		FBlendStateRHIRef Blend;
		FRasterizerStateRHIRef Raster;
		FDepthStencilStateRHIRef Depth;
	};

	/**
	 * Reads what Unreal's StateToString has written. Its own StateFromString can't in 5.9: it expects 66 parts, and there are 68
	 * since the shading rate belongs to them. False: this is from another number of Unreal. Its parts are read with Unreal's own
	 * functions, and those stop the game at a wrong number of numbers, so they are counted first.
	 */
	bool SetState(const std::string& Text, FGraphicsPipelineStateInitializer& What, FState& Held)
	{
		const std::vector<std::pair<std::string, int>> Parts = ReadState(Text);
		constexpr size_t Before = 12, Targets = 4 * MaxSimultaneousRenderTargets, After = 8;
		if (Parts.size() != Before + Targets + After + MaxVertexElementCount) return false;
		if (Parts[0].second != 7 * MaxSimultaneousRenderTargets + 2 || Parts[1].second != 6 || Parts[2].second != 14) return false;
		for (size_t I = 3; I < Parts.size(); ++I) if (Parts[I].second != (I < Before + Targets + After ? 1 : 6)) return false;

		FBlendStateInitializerRHI Blend;
		FPipelineFileCacheRasterizerState Raster;
		FDepthStencilStateInitializerRHI Depth;
		Blend.FromString(FString(UTF8_TO_TCHAR(Parts[0].first.c_str())));
		Raster.FromString(FString(UTF8_TO_TCHAR(Parts[1].first.c_str())));
		Depth.FromString(FString(UTF8_TO_TCHAR(Parts[2].first.c_str())));
		What.BlendState = Held.Blend = RHICreateBlendState(Blend);
		What.RasterizerState = Held.Raster = RHICreateRasterizerState(Raster);
		What.DepthStencilState = Held.Depth = RHICreateDepthStencilState(Depth);

		size_t At = 3;
		const auto Next = [&] { return std::strtoull(Parts[At++].first.c_str(), nullptr, 10); };
		What.NumSamples = static_cast<uint16>(Next());
		What.DepthStencilTargetFormat = static_cast<EPixelFormat>(Next());
		What.DepthStencilTargetFlag = static_cast<ETextureCreateFlags>(Next());
		What.DepthTargetLoadAction = static_cast<ERenderTargetLoadAction>(Next());
		What.StencilTargetLoadAction = static_cast<ERenderTargetLoadAction>(Next());
		What.DepthTargetStoreAction = static_cast<ERenderTargetStoreAction>(Next());
		What.StencilTargetStoreAction = static_cast<ERenderTargetStoreAction>(Next());
		What.PrimitiveType = static_cast<EPrimitiveType>(Next());
		What.RenderTargetsEnabled = static_cast<uint32>(Next());
		for (int32 I = 0; I < MaxSimultaneousRenderTargets; ++I)
		{
			What.RenderTargetFormats[I] = static_cast<uint8>(Next());
			What.RenderTargetFlags[I] = static_cast<ETextureCreateFlags>(Next());
			// Always 0: how it is loaded and stored belongs to no pipeline.
			At += 2;
		}
		What.SubpassHint = static_cast<ESubpassHint>(Next());
		What.SubpassIndex = static_cast<uint8>(Next());
		What.MultiViewCount = static_cast<uint8>(Next());
		What.bHasFragmentDensityAttachment = Next() != 0;
		What.bAllowVariableRateShading = Next() != 0;
		What.ShadingRate = static_cast<EVRSShadingRate>(Next());
		What.bDepthBounds = Next() != 0;
		const uint64 Corners = Next();
		if (Corners > MaxVertexElementCount || What.RenderTargetsEnabled > MaxSimultaneousRenderTargets || What.PrimitiveType >= PT_Num || What.DepthStencilTargetFormat >= PF_MAX) return false;
		for (uint64 I = 0; I < Corners; ++I) Held.Corners.AddZeroed_GetRef().FromString(FString(UTF8_TO_TCHAR(Parts[At++].first.c_str())));
		// It is written in the order of the bytes, and every kind of mesh has its parts in the order of their numbers. Metal tells those two apart.
		Held.Corners.Sort([](const FVertexElement& A, const FVertexElement& B) { return A.StreamIndex != B.StreamIndex ? A.StreamIndex < B.StreamIndex : A.AttributeIndex < B.AttributeIndex; });

		// Whether the picture of depths is in use isn't written at all, and without that Metal makes a pipeline for a picture without one.
		// But Unreal keeps afterwards only what was in use. Whether it is written to, the state says.
		const auto Changes = [&](EStencilOp Fail, EStencilOp DepthFail, EStencilOp Pass) { return Fail != SO_Keep || DepthFail != SO_Keep || Pass != SO_Keep; };
		const bool bMarks = Depth.StencilWriteMask != 0 && ((Depth.bEnableFrontFaceStencil && Changes(Depth.FrontFaceStencilFailStencilOp, Depth.FrontFaceDepthFailStencilOp, Depth.FrontFacePassStencilOp))
			|| (Depth.bEnableBackFaceStencil && Changes(Depth.BackFaceStencilFailStencilOp, Depth.BackFaceDepthFailStencilOp, Depth.BackFacePassStencilOp)));
		const uint32 Used = (What.DepthTargetStoreAction == ERenderTargetStoreAction::ENoAction ? FExclusiveDepthStencil::DepthNop : Depth.bEnableDepthWrite ? FExclusiveDepthStencil::DepthWrite : FExclusiveDepthStencil::DepthRead)
			| (What.StencilTargetStoreAction == ERenderTargetStoreAction::ENoAction ? FExclusiveDepthStencil::StencilNop : bMarks ? FExclusiveDepthStencil::StencilWrite : FExclusiveDepthStencil::StencilRead);
		What.DepthStencilAccess = static_cast<FExclusiveDepthStencil::Type>(Used);
		return true;
	}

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

TUniquePtr<FPacePipelines> FPacePipelines::Create(const UWorld& World)
{
	// Each of these is a shader that this computer may never have seen. Should one of them bring the game down, the next start must not do the same.
	FString Mark;
	FFileHelper::LoadFileToString(Mark, *MarkHere(), FFileHelper::EHashOptions::None, FILEREAD_Silent);
	const int32 Stopped = FCString::Atoi(*Mark);
	FFileHelper::SaveStringToFile(Stopped < 2 ? FString::FromInt(Stopped + 1) : TEXT("1"), *MarkHere());
	if (Stopped) UE_LOG(LogZoomies, Warning, TEXT("Smoothness: the game stopped while pipelines were made ahead. This time %s"), Stopped < 2 ? TEXT("without those that nobody has asked for yet") : TEXT("none are"));
	return Stopped < 2 ? TUniquePtr<FPacePipelines>(new FPacePipelines(World, Stopped == 0)) : nullptr;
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

FPacePipelines::FPacePipelines(const UWorld& World, bool bInSpare)
	: Handmade(CornersLike(true)), Ball(CornersLike(false)), bSpare(bInSpare)
{
	const FPrecomputedVolumetricLightmap* const Baked = World.PersistentLevel ? World.PersistentLevel->PrecomputedVolumetricLightmap : nullptr;
	bBaked = IsStaticLightingAllowed() && Baked && Baked->IsAddedToScene();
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
			FRHIComputeShader* const Code = static_cast<FRHIComputeShader*>(Shader.GetRHIShaderBase(SF_Compute, false));
			if (!Code) return;
			FParts Parts;
			Parts.Hold(Code);
			const FComputePipelineStateRHIRef Done = RHICreateComputePipelineState(FComputePipelineStateInitializer(Code, Shader.GetSpecializationConstants()));
			FScopeLock Lock(&KeptLock);
			if (Done) Kept.Emplace(Done.GetReference());
		}, bSoon);
		return true;
	};

	TMap<FGlobalShaderType*, TSet<int32>> Asked;
	int32 Foreign = 0, Listed = 0, More = 0;
	for (const FRecipe& One : List)
	{
		FShaderType* const Any = FShaderType::GetShaderTypeByName(UTF8_TO_TCHAR(One.Name.c_str()));
		FGlobalShaderType* const Type = Any ? Any->GetGlobalShaderType() : nullptr;
		// The list comes from a computer that draws in another way, so some on it mean nothing here.
		if (!Type || Type->GetFrequency() != SF_Compute || One.Number >= Type->GetPermutationCount() || !Type->ShouldCompilePermutation(Platform, One.Number, Flags) || !Add(Type, One.Number, true)) { ++Foreign; continue; }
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
		Listed, static_cast<int32>(Here.size()), Foreign, More, (FPlatformTime::Seconds() - From) * 1000);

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
	Take(Found, {});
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
		if (!File.Contains(TEXT("/Models/")) && FPackageName::TryConvertFilenameToLongPackageName(File, Package)) Load(Package, bKeep, true);
	}
}

void FPacePipelines::Load(const FString& Package, bool bKeep, bool bAsk)
{
	++Loading;
	LoadPackageAsync(Package, FLoadPackageAsyncDelegate::CreateLambda([this, Package, bKeep, bAsk, Living = TWeakPtr<bool>(Alive)](const FName& Name, UPackage* Loaded, EAsyncLoadingResult::Type)
	{
		if (!Living.IsValid()) return;
		--Loading;
		UMaterialInterface* const Asset = Loaded ? FindObject<UMaterialInterface>(Loaded, *FPackageName::GetShortName(Name)) : nullptr;
		if (!Asset) return;
		int32* const Old = Packages.Find(Package);
		if (Old && Materials[*Old].Asset) Materials[*Old].bKeep |= bKeep;
		else if (Old) Materials[*Old] = { TStrongObjectPtr<UMaterialInterface>(Asset), bKeep };
		else Packages.Add(Package, Materials.Add({ TStrongObjectPtr<UMaterialInterface>(Asset), bKeep }));
		if (bAsk && !Drawn.Contains(Package))
		{
			Materials[Packages[Package]].bAsk = true;
			Waiting.Add(Packages[Package]);
		}
		if (Old) return;
		for (auto One = WaitFor.CreateKeyIterator(Package); One; ++One)
		{
			if (--Missing[One.Value()] == 0) Ready.Add(One.Value());
			One.RemoveCurrent();
		}
	}));
}

void FPacePipelines::AddUsed(const std::vector<FUsed>& Here, const std::vector<FUsed>& Elsewhere)
{
	for (const FUsed& One : Here) for (const std::string& Each : One.Materials()) Drawn.Add(UTF8_TO_TCHAR(Each.c_str()));
	Used = JoinUsed(Here, Elsewhere, MostUsed);
	UsedSoon = static_cast<int32>(Here.empty() ? Used.size() : Here.size());
	Missing.SetNumZeroed(static_cast<int32>(Used.size()));
	TSet<FString> Needed;
	// From the back, because the last of Ready comes first, and the list begins with what he sees first.
	for (int32 I = Missing.Num() - 1; I >= 0; --I)
	{
		for (const std::string& One : Used[I].Materials())
		{
			const FString Package = UTF8_TO_TCHAR(One.c_str());
			WaitFor.Add(Package, I);
			++Missing[I];
			Needed.Add(Package);
		}
		if (Missing[I] == 0) Ready.Add(I);
	}
	// What isn't on this computer's disk may be left out of the package, or have gone with an older number of the game.
	// A material of a single model has large pictures of its own, so only those that everything here comes from stay.
	for (const FString& One : Needed)
	{
		if (FPackageName::IsValidLongPackageName(One, true) && FPackageName::DoesPackageExist(One)) Load(One, One.StartsWith(TEXT("/Engine/")) || (!One.StartsWith(TEXT("/ZoomiesShowcase/")) && FPackageName::GetShortName(One).StartsWith(TEXT("M_"))), false);
	}
}

FRHIShader* FPacePipelines::Find(const FUsed& One, int32 Which, EShaderFrequency& Frequency, bool& bLater) const
{
	const FShaderName& Name = One.Shaders[Which];
	FShaderType* const Kind = FShaderType::GetShaderTypeByName(UTF8_TO_TCHAR(Name.Kind.c_str()));
	if (!Kind || Name.Number >= Kind->GetPermutationCount()) return nullptr;
	Frequency = Kind->GetFrequency();
	if (Name.Material.empty())
	{
		FPlatformTypeLayoutParameters Layout;
		Layout.InitializeForCurrent();
		const FGlobalShaderType* const Own = Kind->GetGlobalShaderType();
		const FGlobalShaderMap* const Map = GetGlobalShaderMap(GMaxRHIShaderPlatform);
		if (!Own || !Map || !Own->ShouldCompilePermutation(GMaxRHIShaderPlatform, Name.Number, GetShaderPermutationFlags(Layout))) return nullptr;
		UE_GLOBAL_SHADER_REQUEST_SUPPRESS_SCOPE();
		const TShaderRef<FShader> Shader = Map->GetShader(Kind, Name.Number);
		return Shader.IsValid() ? Shader.GetRHIShaderBase(Frequency, false) : nullptr;
	}
	const int32* const Place = Packages.Find(UTF8_TO_TCHAR(Name.Material.c_str()));
	const UMaterialInterface* const Asset = Place ? Materials[*Place].Asset.Get() : nullptr;
	// Let go of in the meantime. It may come back.
	if (Place && !Asset) { bLater = true; return nullptr; }
	const FMaterialResource* const Resource = Asset ? Asset->GetMaterialResource(GMaxRHIShaderPlatform, GetCachedScalabilityCVars().MaterialQualityLevel) : nullptr;
	const FVertexFactoryType* const Corners = Name.Corners.empty() ? nullptr : FVertexFactoryType::GetVFByName(UTF8_TO_TCHAR(Name.Corners.c_str()));
	if (!Resource || (Name.Corners.empty() ? !Kind->GetMaterialShaderType() : !Corners || !Kind->GetMeshMaterialShaderType())) return nullptr;
	if (!Resource->GetGameThreadShaderMap()) { bLater = true; return nullptr; }
	FMaterialShaderTypes Wanted;
	Wanted.AddShaderType(Kind, Name.Number);
	FMaterialShaders Found;
	TShaderRef<FShader> Shader;
	// Unreal knows by itself which ones can't be made for this computer, and asks for the others.
	if (!Resource->TryGetShaders(Wanted, Corners, Found) || !Found.TryGetShader(Frequency, Shader) || !Shader.IsValid())
	{
		// A few exist only together with the others of their pipeline, such as those that draw nothing but depth.
		const FMaterialShaderMap* const Map = Resource->GetGameThreadShaderMap();
		const FMeshMaterialShaderMap* const Own = Corners ? Map->GetMeshShaderMap(Corners) : nullptr;
		const auto Fits = [&](const FShaderPipelineType& Pipeline)
		{
			int32 Stages = 0;
			for (const FShaderName& Each : One.Shaders)
			{
				if (Each.Kind.empty()) continue;
				if (!Pipeline.GetStages().ContainsByPredicate([&](const FShaderType* Stage) { return Each.Kind == TCHAR_TO_UTF8(Stage->GetName()); })) return false;
				++Stages;
			}
			return Stages == Pipeline.GetStages().Num();
		};
		FShader* Its = nullptr;
		for (TLinkedList<FShaderPipelineType*>::TIterator Each(FShaderPipelineType::GetTypeList()); Own && !Its && Each; Each.Next())
		{
			if (FShaderPipeline* const Together = Fits(**Each) ? Own->GetShaderPipeline(*Each) : nullptr) Its = Together->GetShader(Frequency);
		}
		if (!Its) { bLater = true; return nullptr; }
		Shader = TShaderRef<FShader>(Its, *Map);
	}
	return Shader.GetRHIShaderBase(Frequency, false);
}

bool FPacePipelines::MakeAgain(const FUsed& One, bool bSoon)
{
	FRHIShader* Shaders[std::tuple_size_v<decltype(One.Shaders)>] = {};
	static constexpr EShaderFrequency Places[] = { SF_Vertex, SF_Pixel, SF_Mesh, SF_Amplification, SF_Geometry };
	bool bLater = false;
	for (int32 I = 0; I < UE_ARRAY_COUNT(Shaders); ++I)
	{
		if (One.Shaders[I].Kind.empty()) continue;
		EShaderFrequency Is = SF_NumFrequencies;
		Shaders[I] = Find(One, I, Is, bLater);
		const FString Name = FString::Printf(TEXT("%hs for %hs on %s"), One.Shaders[I].Kind.c_str(), One.Shaders[I].Corners.c_str(), *FPackageName::GetShortName(UTF8_TO_TCHAR(One.Shaders[I].Material.c_str())));
		if (bLater) { Absent.Add(Name); return false; }
		Absent.Remove(Name);
		if (!Shaders[I] || Is != (One.IsGraphics() ? Places[I] : SF_Compute)) { ++Strange; return true; }
		if (const FShaderHash Hash = Shaders[I]->GetHash(); !Names.Contains(Hash)) Names.Add(Hash, One.Shaders[I]);
	}
	if (!One.IsGraphics())
	{
		++(Take(FComputePipelineStateInitializer(static_cast<FRHIComputeShader*>(Shaders[0]), {}), bSoon) ? UsedAgain : Twice);
		return true;
	}

	// As Unreal does it in a packaged game.
	FGraphicsPipelineStateInitializer What;
	FState State;
	if (!SetState(One.State, What, State) || (Shaders[2] ? !GRHISupportsMeshShadersTier0 : !Shaders[0])) { ++Strange; return true; }
	FBoundShaderStateInput& Bound = What.BoundShaderState;
	if (Shaders[2])
	{
		Bound.SetMeshShader(static_cast<FRHIMeshShader*>(Shaders[2]));
		if (Shaders[3]) Bound.SetAmplificationShader(static_cast<FRHIAmplificationShader*>(Shaders[3]));
	}
	else
	{
		Bound.VertexDeclarationRHI = PipelineStateCache::GetOrCreateVertexDeclaration(State.Corners);
		Bound.VertexShaderRHI = static_cast<FRHIVertexShader*>(Shaders[0]);
		if (Shaders[4]) Bound.SetGeometryShader(static_cast<FRHIGeometryShader*>(Shaders[4]));
	}
	Bound.PixelShaderRHI = static_cast<FRHIPixelShader*>(Shaders[1]);
	What.StatePrecachePSOHash = RHIComputeStatePrecachePSOHash(What);
	++(Take(What, bSoon) ? UsedAgain : Twice);
	return true;
}

FString FPacePipelines::GetUsed() const
{
	int32 Alone = 0;
	for (const int32 One : Missing) Alone += One > 0;
	return FString::Printf(TEXT("of %d that the game had drawn with before %d were made, %d were there already, %d wait for a material that isn't here, %d for a shader%s, %d mean nothing on this computer"), Missing.Num(), UsedAgain, Twice, Alone, Ready.Num() + Again.Num(), Absent.IsEmpty() ? TEXT("") : *(TEXT(" (") + FString::Join(Absent, TEXT("; ")).Left(400) + TEXT(")")), Strange);
}

void FPacePipelines::LetGo()
{
	// Their places stay, because others stand in Waiting by theirs. Those that still wait for a shader keep theirs until the next time.
	TSet<FString> Needed;
	for (const TArray<int32>* const Some : { &Ready, &Again }) for (const int32 One : *Some) for (const std::string& Each : Used[One].Materials()) Needed.Add(UTF8_TO_TCHAR(Each.c_str()));
	for (const TPair<FString, int32>& One : Packages)
	{
		if (!Materials[One.Value].bKeep && !Needed.Contains(One.Key)) Materials[One.Value].Asset.Reset();
	}
}

void FPacePipelines::CollectAgain(bool bOnlyKept)
{
	Waiting.Reset();
	// From the back, because the last of Waiting comes first.
	for (int32 I = Materials.Num() - 1; I >= 0; --I) if (Materials[I].bAsk && Materials[I].Asset && (Materials[I].bKeep || !bOnlyKept)) Waiting.Add(I);
	AgainAt = 0;
}

void FPacePipelines::CollectUsed(double Seconds)
{
	const double Now = FPlatformTime::Seconds();
	if (!Again.IsEmpty() && Now > AgainAt)
	{
		AgainAt = Now + 1;
		Ready.Append(Again);
		Again.Reset();
	}
	while (!Ready.IsEmpty())
	{
		const int32 One = Ready.Pop(EAllowShrinking::No);
		if (!MakeAgain(Used[One], One < UsedSoon)) Again.Add(One);
		if (FPlatformTime::Seconds() > Now + Seconds) return;
	}
}

void FPacePipelines::Collect(double Seconds)
{
	const double Until = FPlatformTime::Seconds() + Seconds;
	CollectUsed(Seconds);
	while (!Waiting.IsEmpty())
	{
		if (const UMaterialInterface* const Asset = Materials[Waiting.Pop(EAllowShrinking::No)].Asset.Get()) Ask(*Asset);
		if (FPlatformTime::Seconds() > Until) return;
	}
}

/** What our materials will be drawn on once he is there: at the welcome screen nothing of it stands yet. */
void FPacePipelines::Ask(const UMaterialInterface& Material)
{
	const FMaterialResource* const Resource = Material.GetMaterialResource(GMaxRHIShaderPlatform, GetCachedScalabilityCVars().MaterialQualityLevel);
	const UMaterial* const Base = Material.GetMaterial();
	if (!Resource || !Base) return;

	// The test area is all Nanite, as far as Nanite can draw it.
	TArray<FDrawn, TInlineAllocator<3>> Ways;
	const bool bThrough = IsTranslucentBlendMode(*Resource);
	const auto Add = [&](const TCHAR* Name) -> FDrawn*
	{
		const FVertexFactoryType* const Type = FVertexFactoryType::GetVFByName(Name);
		return Type ? &Ways.Add_GetRef({ Type, {} }) : nullptr;
	};
	if (Base->GetUsageByFlag(MATUSAGE_Nanite) && !bThrough) Add(TEXT("FNaniteVertexFactory"));
	else
	{
		if (Base->GetUsageByFlag(MATUSAGE_InstancedStaticMeshes)) Add(TEXT("FInstancedStaticMeshVertexFactory"));
		if (FDrawn* const One = Add(TEXT("FLocalVertexFactory"))) One->Corners = { Handmade, Ball };
	}

	FPSOPrecacheParams Params;
	Params.SetMobility(EComponentMobility::Movable);
	Params.bStaticLighting = false;
	Params.bCastShadow = !bThrough;
	// Plants that sway do so only close by, and further off they are drawn another way.
	Params.bAnyMaterialHasWorldPositionOffset = Params.bHasWPODistance = Material.IsUsingWorldPositionOffset_Concurrent(GMaxRHIShaderPlatform);
	Ask(Material, Ways, Params);
}

/** What is there already, if he sees it at the welcome screen or not: the flyer, the stars, the globe. These say themselves how they are drawn. */
void FPacePipelines::AddWorld(UWorld& World)
{
	// After a flight here it is written down what they need.
	if (!Drawn.IsEmpty()) return;
	const FVertexFactoryType* const Usual = FVertexFactoryType::GetVFByName(TEXT("FLocalVertexFactory"));
	TSet<uint32> Done;
	for (FActorIterator Actor(&World); Actor; ++Actor)
	{
		Actor->ForEachComponent<UPrimitiveComponent>(true, [&](UPrimitiveComponent* Component)
		{
			if (!Component->IsRegistered()) return;
			FPSOPrecacheParams Params;
			Component->SetupPrecachePSOParams(Params);
			FMaterialInterfacePSOPrecacheParamsList Parts;
			Component->CollectPSOPrecacheData(Params, Parts);
			const UStaticMeshComponent* const Solid = Cast<UStaticMeshComponent>(Component);
			const UStaticMesh* const Mesh = Solid ? Solid->GetStaticMesh() : nullptr;
			FVertexDeclarationElementList Corners;
			if (Mesh && Mesh->GetRenderData() && !Mesh->GetRenderData()->LODResources.IsEmpty()) Corners = CornersOf(Mesh->GetRenderData()->LODResources[0].VertexBuffers, Mesh->GetLightMapCoordinateIndex());
			for (const FMaterialInterfacePSOPrecacheParams& Part : Parts)
			{
				if (!Part.MaterialInterface) continue;
				TArray<FDrawn, TInlineAllocator<3>> Ways;
				uint32 Hash = HashCombine(GetTypeHash(Part.PSOPrecacheParams), PointerHash(Part.MaterialInterface->GetMaterialResource(GMaxRHIShaderPlatform)));
				for (const FPSOPrecacheVertexFactoryData& Way : Part.VertexFactoryDataList)
				{
					FDrawn& One = Ways.Add_GetRef({ Way.VertexFactoryType, {} });
					if (Way.CustomDefaultVertexDeclaration) Way.CustomDefaultVertexDeclaration->GetInitializer(One.Corners.AddDefaulted_GetRef());
					else if (!Corners.IsEmpty() && Way.VertexFactoryType == Usual) One.Corners = { Corners };
					Hash = HashCombine(Hash, PointerHash(Way.VertexFactoryType));
					for (const FVertexDeclarationElementList& List : One.Corners) for (const FVertexElement& Each : List) Hash = HashCombine(Hash, FCrc::MemCrc32(&Each, sizeof(Each)));
				}
				bool bKnown = false;
				Done.Add(Hash, &bKnown);
				if (!bKnown) Ask(*Part.MaterialInterface, Ways, Part.PSOPrecacheParams);
			}
		});
	}
}

/** Goes through everything that Unreal could draw with this material, the way its own preparing does in a game without the editor. */
void FPacePipelines::Ask(const UMaterialInterface& Material, TConstArrayView<FDrawn> Ways, const FPSOPrecacheParams& Params)
{
	const FMaterialResource* const Resource = Material.GetMaterialResource(GMaxRHIShaderPlatform, GetCachedScalabilityCVars().MaterialQualityLevel);
	// A shader that isn't there yet is asked for by this, and Unreal makes it.
	if (!Resource || !Resource->GetGameThreadShaderMap() || Resource->IsUIMaterial()) return;
	const FMaterialShaderMap& Map = *Resource->GetGameThreadShaderMap();
	const bool bLit = bBaked && Resource->GetShadingModels().IsLit();

	FSceneTexturesConfigInitSettings Settings;
	Settings.FeatureLevel = GMaxRHIFeatureLevel;
	FSceneTexturesConfig Textures;
	Textures.Init(Settings);
	const EShadingPath Path = GetFeatureLevelShadingPath(GMaxRHIFeatureLevel);
	for (const FDrawn& Way : Ways)
	{
		if (!Way.Type->SupportsPSOPrecaching()) continue;
		TMap<FShaderId, TShaderRef<FShader>> Shaders;
		if (const FMeshMaterialShaderMap* const Own = bLit ? Map.GetMeshShaderMap(Way.Type) : nullptr) Own->GetShaderList(Map, 0, Shaders);
		for (int32 I = 0; I < static_cast<int32>(FPSOCollectorCreateManager::MaxPSOCollectorCount); ++I)
		{
			const PSOCollectorCreateFunction Create = FPSOCollectorCreateManager::GetCreateFunction(Path, I);
			if (!Create) continue;
			const FString Pass = FPSOCollectorCreateManager::GetName(Path, I);
			if (Algo::AnyOf(NeverDrawn, [&](const TCHAR* const One) { return Pass.Contains(One); })) continue;
			const TUniquePtr<IPSOCollector> Collector(Create(GMaxRHIFeatureLevel));
			if (!Collector) continue;
			TArray<FPSOPrecacheData> Found;
			Collector->CollectPSOInitializers(Textures, *Resource, FPSOPrecacheVertexFactoryData(Way.Type), Params, Found);
			if (bLit) Found.RemoveAll([&](FPSOPrecacheData& One)
			{
				if (One.Type == FPSOPrecacheData::EType::Compute) return !SetBakedLight(*Resource, Way.Type, Shaders, One.ComputeInitializer.ComputeShader);
				FBoundShaderStateInput& Drawn = One.GraphicsPSOInitializer.BoundShaderState;
				return !SetBakedLight(*Resource, Way.Type, Shaders, Drawn.PixelShaderRHI) || !SetBakedLight(*Resource, Way.Type, Shaders, Drawn.VertexShaderRHI);
			});
			if (const int32 New = Take(Found, Way.Corners)) Passes.FindOrAdd(Pass) += New;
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

int32 FPacePipelines::Take(const TArray<FPSOPrecacheData>& Found, TConstArrayView<FVertexDeclarationElementList> Corners)
{
	int32 New = 0;
	for (const FPSOPrecacheData& One : Found)
	{
		const bool bSoon = (One.bRequired || One.Type == FPSOPrecacheData::EType::Compute) && Drawn.IsEmpty();
		if (One.Type == FPSOPrecacheData::EType::Compute) { New += Take(One.ComputeInitializer, bSoon); continue; }
		FGraphicsPipelineStateInitializer What = One.GraphicsPSOInitializer;
		FBoundShaderStateInput& Shaders = What.BoundShaderState;
		// The same that Unreal looks at before it hands one on.
		if (Shaders.GetMeshShader() ? !GRHISupportsMeshShadersTier0 : !Shaders.VertexShaderRHI || !Shaders.VertexDeclarationRHI) continue;
		FVertexDeclarationElementList Assumed;
		// Only what Unreal prepares for meshes has no distances.
		if (!Shaders.VertexDeclarationRHI || !Shaders.VertexDeclarationRHI->GetInitializer(Assumed) || Assumed.IsEmpty() || Assumed[0].Stride) { New += Take(What, bSoon); continue; }
		// With places only, the number of the thing comes second, and else as the thirteenth or eleventh.
		const bool bWhole = Assumed.Last().AttributeIndex > 1;
		if (bWhole && !Corners.IsEmpty()) for (const FVertexDeclarationElementList& True : Corners)
		{
			Shaders.VertexDeclarationRHI = PipelineStateCache::GetOrCreateVertexDeclaration(True);
			New += Take(What, bSoon);
		}
		else
		{
			SetDistances(Assumed);
			Shaders.VertexDeclarationRHI = PipelineStateCache::GetOrCreateVertexDeclaration(Assumed);
			New += Take(What, bSoon);
		}
	}
	return New;
}

bool FPacePipelines::Take(const FComputePipelineStateInitializer& What, bool bSoon)
{
	if (!What.ComputeShader) return false;
	bool bKnown = false;
	Known.Add(HashCombineFast(PointerHash(What.ComputeShader), GetTypeHash(What.SpecializationConstants)), &bKnown);
	if (bKnown) return false;
	FParts Parts;
	Parts.Hold(What.ComputeShader);
	Make([this, What, Parts = MoveTemp(Parts)]
	{
		const FComputePipelineStateRHIRef Done = RHICreateComputePipelineState(What);
		FScopeLock Lock(&KeptLock);
		if (Done) Kept.Emplace(Done.GetReference());
	}, bSoon);
	return true;
}

bool FPacePipelines::Take(const FGraphicsPipelineStateInitializer& What, bool bSoon)
{
	const FBoundShaderStateInput& Shaders = What.BoundShaderState;
	bool bKnown = false;
	// Unreal's own number for it doesn't count the distances between corners. Each layout is kept once, so its address will do.
	Known.Add(HashCombineFast(RHIComputePrecachePSOHash(What), PointerHash(Shaders.VertexDeclarationRHI)), &bKnown);
	if (bKnown) return false;
	FParts Parts;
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
	}, bSoon);
	return true;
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
