#include "PaceRecord.h"

#include "Async/Async.h"
#include "GlobalShader.h"
#include "GlobalShaderRequestRecord.h"
#include "HAL/IConsoleManager.h"
#include "MaterialShared.h"
#include "Materials/MaterialInterface.h"
#include "Misc/FileHelper.h"
#include "Misc/PackageName.h"
#include "Misc/Paths.h"
#include "RHIGlobals.h"
#include "RHIShaderPlatform.h"
#include "UObject/Package.h"
#include "UObject/UObjectIterator.h"
#include "UnrealEngine.h"
#include "ZoomiesCoreLog.h"

using namespace ZoomiesPace;

namespace
{
	/** More than all places and looks together have needed. */
	constexpr size_t Most = 3000;

	/** Each way to draw has a list of its own, because another computer's may be copied here. */
	FString ListHere() { return FPaths::ProjectSavedDir() / TEXT("Pipelines") / FString::Printf(TEXT("used-%s.txt"), *LexToString(GMaxRHIShaderPlatform)); }

	std::vector<FUsed> Read(const FString& Path)
	{
		FString Text;
		if (!FFileHelper::LoadFileToString(Text, *Path, FFileHelper::EHashOptions::None, FILEREAD_Silent)) return {};
		return ReadUsed(TCHAR_TO_UTF8(*Text));
	}
}

std::vector<FUsed> FPaceRecord::GetElsewhere() { return Read(FPaths::ProjectPluginsDir() / TEXT("ZoomiesPace/Resources/used.txt")); }

FPaceRecord::FPaceRecord() : Used(Read(ListHere()))
{
	// Unreal keeps such a record for packaged games only. In the editor's program nobody starts it, but everything for it is there.
	const auto On = [](const TCHAR* Name) { if (IConsoleVariable* const One = IConsoleManager::Get().FindConsoleVariable(Name)) One->Set(1, ECVF_SetByCode); };
	On(TEXT("r.ShaderPipelineCache.Enabled"));
	On(TEXT("r.ShaderPipelineCache.ReportPSO"));
	GRHISupportsPipelineFileCache = true;
	FPipelineFileCacheManager::Initialize(1);
	Told = FPipelineFileCacheManager::OnPipelineStateLogged().AddLambda([this](const FPipelineCacheFileFormatPSO& One)
	{
		if (One.Type != FPipelineCacheFileFormatPSO::DescriptorType::RayTracing) New.Add(One);
	});
}

FPaceRecord::~FPaceRecord()
{
	FPipelineFileCacheManager::OnPipelineStateLogged().Remove(Told);
	if (Writing.IsValid()) Writing.Wait();
}

void FPaceRecord::Save(const TMap<FShaderHash, FShaderName>& Known)
{
	if (New.IsEmpty() || bLooking) return;
	bLooking = true;
	const auto Want = [&](const FShaderHash& Hash)
	{
		if (Hash == FShaderHash() || Names.Contains(Hash)) return;
		if (const FShaderName* const Name = Known.Find(Hash)) Names.Add(Hash, *Name);
		else Wanted.Add(Hash);
	};
	for (const FPipelineCacheFileFormatPSO& One : New)
	{
		if (One.Type == FPipelineCacheFileFormatPSO::DescriptorType::Compute) { Want(One.ComputeDesc.ComputeShader); continue; }
		for (const FShaderHash* const Hash : { &One.GraphicsDesc.VertexShader, &One.GraphicsDesc.FragmentShader, &One.GraphicsDesc.MeshShader, &One.GraphicsDesc.AmplificationShader, &One.GraphicsDesc.GeometryShader }) Want(*Hash);
	}
	for (TObjectIterator<UMaterialInterface> One; One; ++One)
	{
		// Those made in flight draw with the shaders of the one they come from, and a file is what another start can find.
		if (One->GetOutermost() != GetTransientPackage() && !One->HasAnyFlags(RF_Transient) && FPackageName::GetShortName(One->GetOutermost()->GetName()) == One->GetName()) Materials.Add(*One);
	}
	for (TLinkedList<FShaderType*>::TIterator One(FShaderType::GetTypeList()); One; One.Next()) if (One->GetGlobalShaderType()) Kinds.Add(*One);
}

void FPaceRecord::Tick(double Seconds)
{
	if (!bLooking) return;
	const double Until = FPlatformTime::Seconds() + Seconds;
	while (!Wanted.IsEmpty() && !(Kinds.IsEmpty() && Materials.IsEmpty()))
	{
		if (!Kinds.IsEmpty()) Look(*Kinds.Pop(EAllowShrinking::No));
		else if (const UMaterialInterface* const One = Materials.Pop(EAllowShrinking::No).Get()) Look(*One);
		if (FPlatformTime::Seconds() > Until) return;
	}
	Write();
}

void FPaceRecord::Finish(const TMap<FShaderHash, FShaderName>& Known)
{
	Save(Known);
	Tick(1e9);
}

/** One of Unreal's own shaders, in all its variants that there are. */
void FPaceRecord::Look(FShaderType& Kind)
{
	const FGlobalShaderMap* const Map = GetGlobalShaderMap(GMaxRHIShaderPlatform);
	if (!Map) return;
	UE_GLOBAL_SHADER_REQUEST_SUPPRESS_SCOPE();
	for (int32 Number = 0; Number < Kind.GetPermutationCount(); ++Number)
	{
		const TShaderRef<FShader> Shader = Map->GetShader(&Kind, Number);
		if (!Shader.IsValid() || !Shader.GetResource()) continue;
		const FShaderHash Hash = Shader.GetResource()->GetShaderHash(Shader->GetResourceIndex());
		if (Wanted.Remove(Hash)) Names.Add(Hash, { TCHAR_TO_UTF8(Kind.GetName()), Number, {}, {} });
	}
}

void FPaceRecord::Look(const UMaterialInterface& Material)
{
	const FMaterialResource* const Resource = Material.GetMaterialResource(GMaxRHIShaderPlatform, GetCachedScalabilityCVars().MaterialQualityLevel);
	const FMaterialShaderMap* const Map = Resource ? Resource->GetGameThreadShaderMap() : nullptr;
	bool bKnown = !Map;
	if (Map) Looked.Add(Map, &bKnown);
	if (bKnown) return;
	TMap<FShaderId, TShaderRef<FShader>> All;
	Map->GetShaderList(All);
	for (const TPair<FShaderId, TShaderRef<FShader>>& One : All)
	{
		if (!One.Value.IsValid() || !One.Value.GetResource() || !One.Key.Type) continue;
		const FShaderHash Hash = One.Value.GetResource()->GetShaderHash(One.Value->GetResourceIndex());
		if (Wanted.Remove(Hash)) Names.Add(Hash, { TCHAR_TO_UTF8(One.Key.Type->GetName()), One.Key.PermutationId, One.Key.VFType ? TCHAR_TO_UTF8(One.Key.VFType->GetName()) : "", TCHAR_TO_UTF8(*Material.GetOutermost()->GetName()) });
	}
}

void FPaceRecord::Write()
{
	bLooking = false;
	Materials.Reset();
	Kinds.Reset();
	Looked.Reset();
	std::vector<FUsed> Now;
	int32 Nameless = 0;
	for (const FPipelineCacheFileFormatPSO& One : New)
	{
		FUsed Its;
		bool bAll = true;
		const auto Put = [&](int32 Place, const FShaderHash& Hash)
		{
			if (Hash == FShaderHash()) return;
			if (const FShaderName* const Name = Names.Find(Hash)) Its.Shaders[Place] = *Name;
			else bAll = false;
		};
		if (One.Type == FPipelineCacheFileFormatPSO::DescriptorType::Compute)
		{
			Put(0, One.ComputeDesc.ComputeShader);
			// Unreal's own have a list already.
			if (bAll && Its.Shaders[0].Material.empty()) continue;
		}
		else
		{
			Put(0, One.GraphicsDesc.VertexShader);
			Put(1, One.GraphicsDesc.FragmentShader);
			Put(2, One.GraphicsDesc.MeshShader);
			Put(3, One.GraphicsDesc.AmplificationShader);
			Put(4, One.GraphicsDesc.GeometryShader);
			Its.State = TCHAR_TO_UTF8(*One.GraphicsDesc.StateToString());
		}
		if (bAll) Now.push_back(MoveTemp(Its));
		else ++Nameless;
	}
	Wanted.Reset();
	New.Reset();
	const size_t Before = Used.size();
	Used = JoinUsed(Used, Now, Most);
	UE_LOG(LogZoomies, Log, TEXT("Pipelines: %d are written down for the next start, %d of them new. Of %d nobody knows the shaders"), static_cast<int32>(Used.size()), static_cast<int32>(Used.size() - Before), Nameless);
	if (Used.size() == Before) return;
	if (Writing.IsValid()) Writing.Wait();
	Writing = Async(EAsyncExecution::Thread, [Path = ListHere(), Used = Used]
	{
		// Beside it first: the game may end in the middle of this.
		const FString Half = Path + TEXT(".half");
		if (FFileHelper::SaveStringToFile(FString(UTF8_TO_TCHAR(WriteUsed(Used).c_str())), *Half, FFileHelper::EEncodingOptions::ForceUTF8WithoutBOM)) IFileManager::Get().Move(*Path, *Half, true, true, false, true);
	});
}
