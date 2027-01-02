#include "ZoomiesShowcaseMaker.h"

#include "ShowcaseFile.h"
#include "ZoomiesShowcaseLog.h"

#include <atomic>

#if WITH_EDITOR
#include "Async/ParallelFor.h"
#include "DistanceFieldAtlas.h"
#include "Engine/StaticMesh.h"
#include "Materials/MaterialInterface.h"
#include "MeshCardBuild.h"
#include "MeshDescription.h"
#include "Misc/PackageName.h"
#include "PhysicsEngine/BodySetup.h"
#include "StaticMeshAttributes.h"
#include "UObject/Package.h"
#include "UObject/SavePackage.h"
#endif

int32 UZoomiesShowcaseMaker::CountModels(const FString& File)
{
	return FShowcaseFile(File).Num();
}

bool UZoomiesShowcaseMaker::UnpackPicture(const FString& File, const FString& To)
{
	TArray<uint8> In;
	uint32 Head[3];
	if (!FFileHelper::LoadFileToArray(In, *File) || In.Num() < 12) return false;
	FMemory::Memcpy(Head, In.GetData(), 12);
	const uint32 Wide = Head[1], High = Head[2];
	if (Head[0] != 0x3143505au || !Wide || !High || Wide > 16384 || High > 16384) return false;
	TArray<uint8> Out;
	Out.SetNumZeroed(18 + int64(Wide) * High * 3);
	Out[2] = 2; // plain colours, the top row first
	Out[12] = uint8(Wide); Out[13] = uint8(Wide >> 8); Out[14] = uint8(High); Out[15] = uint8(High >> 8); Out[16] = 24; Out[17] = 0x20;
	int64 At = 12;
	TArray<int32> Map;
	Map.SetNumUninitialized(int64(Wide) * High);
	for (int32 K = 0; K < 3; K++)
	{
		uint32 Size = 0;
		if (At + 4 > In.Num()) return false;
		FMemory::Memcpy(&Size, &In[At], 4);
		if (At + 4 + Size > In.Num()) return false;
		Tight::FReader Code(In.GetData() + At + 4, Size);
		Tight::Map(Code, Map.GetData(), int(Wide), int(High), nullptr, 2, 0);
		if (Code.Bad) return false;
		for (int64 I = 0; I < Map.Num(); I++) Out[18 + I * 3 + K] = uint8(FMath::Clamp(Map[I], 0, 255));
		At += 4 + Size;
	}
	return FFileHelper::SaveArrayToFile(Out, *To);
}

#if WITH_EDITOR
namespace
{
	/** The model in Unreal's own editable form. Safe off the game thread. */
	void Describe(const FShowcaseModel& Model, FMeshDescription& Mesh)
	{
		FStaticMeshAttributes Attributes(Mesh);
		Attributes.Register();
		const int32 Corners = Model.Positions.Num(), Triangles = Model.TriangleSlots.Num(), Sheets = Model.UV1.IsEmpty() ? 1 : 2;
		Mesh.ReserveNewVertices(Corners);
		Mesh.ReserveNewVertexInstances(Corners);
		Mesh.ReserveNewTriangles(Triangles);
		Mesh.ReserveNewEdges(Triangles * 3);
		TVertexAttributesRef<FVector3f> Positions = Attributes.GetVertexPositions();
		TVertexInstanceAttributesRef<FVector3f> Normals = Attributes.GetVertexInstanceNormals();
		TVertexInstanceAttributesRef<FVector2f> UVs = Attributes.GetVertexInstanceUVs();
		TVertexInstanceAttributesRef<FVector4f> Colors = Attributes.GetVertexInstanceColors();
		TPolygonGroupAttributesRef<FName> Slots = Attributes.GetPolygonGroupMaterialSlotNames();
		UVs.SetNumChannels(Sheets);

		// Corners in the same place become one vertex, or Nanite tears the seams apart when it simplifies.
		TMap<FIntVector, FVertexID> Welded;
		Welded.Reserve(Corners);
		for (int32 I = 0; I < Corners; I++)
		{
			const FVector3f& P = Model.Positions[I];
			const FIntVector Cell(FMath::RoundToInt(P.X * 200.0f), FMath::RoundToInt(P.Y * 200.0f), FMath::RoundToInt(P.Z * 200.0f));
			FVertexID* Found = Welded.Find(Cell);
			if (!Found)
			{
				const FVertexID New = Mesh.CreateVertex();
				Positions[New] = P;
				Found = &Welded.Add(Cell, New);
			}
			const FVertexInstanceID Corner = Mesh.CreateVertexInstance(*Found);
			Normals[Corner] = Model.Normals[I];
			UVs.Set(Corner, 0, Model.UVs[I]);
			if (Sheets > 1) UVs.Set(Corner, 1, Model.UV1[I]);
			// Stored as bytes, and read back as the same bytes.
			Colors[Corner] = FVector4f(FLinearColor(Model.Colors[I]));
		}
		TArray<FPolygonGroupID> Groups;
		for (const FString& Slot : Model.Slots)
		{
			Groups.Add(Mesh.CreatePolygonGroup());
			Slots[Groups.Last()] = FName(Slot);
		}
		for (int32 T = 0; T < Triangles; T++)
		{
			FVertexInstanceID Corner[3];
			for (int32 K = 0; K < 3; K++) Corner[K] = FVertexInstanceID(Model.Indices[T * 3 + K]);
			const FVertexID A = Mesh.GetVertexInstanceVertex(Corner[0]), B = Mesh.GetVertexInstanceVertex(Corner[1]), C = Mesh.GetVertexInstanceVertex(Corner[2]);
			if (A == B || B == C || C == A) continue;
			Mesh.CreateTriangle(Groups[Model.TriangleSlots[T]], Corner);
		}
	}
}
#endif

#if WITH_EDITOR
namespace
{
	/** A tree is solid at its trunk and in the thick of its crown: nobody bumps into single leaves. */
	void Trunk(const FShowcaseModel& Model, UBodySetup& Body)
	{
		const int32 Bark = Model.Slots.IndexOfByKey(TEXT("bark"));
		float Wide = 0.0f, High = 0.0f, Reach = 0.0f;
		for (int32 T = 0; T < Model.TriangleSlots.Num(); T++)
		{
			const FVector3f& P = Model.Positions[Model.Indices[T * 3]];
			High = FMath::Max(High, P.Z);
			if (Model.TriangleSlots[T] == Bark && P.Z > 40.0f && P.Z < 120.0f) Wide = FMath::Max(Wide, FMath::Sqrt(P.X * P.X + P.Y * P.Y));
			Reach += FMath::Sqrt(P.X * P.X + P.Y * P.Y) / Model.TriangleSlots.Num();
		}
		Wide = FMath::Clamp(Wide, 5.0f, 60.0f);
		Body.AggGeom.EmptyElements();
		FKSphylElem Stem(Wide, FMath::Max(High * 0.85f - Wide * 2.0f, 1.0f));
		Stem.Center = FVector(0.0, 0.0, High * 0.425);
		Body.AggGeom.SphylElems.Add(Stem);
		FKSphylElem Crown(Reach * 0.5f, FMath::Max(High * 0.45f - Reach, 1.0f));
		Crown.Center = FVector(0.0, 0.0, High * 0.65);
		Body.AggGeom.SphylElems.Add(Crown);
	}
}
#endif

#if WITH_EDITOR
namespace
{
	/** So many triangles are made side by side: they take about 2.5 KB each until they are saved, and half of what is free stays free. */
	int32 AtOnce()
	{
		return int32(FMath::Clamp<uint64>(FPlatformMemory::GetStats().AvailablePhysical / 2 / 2560, 150000, 1200000));
	}

	FString MakeLot(TArray<FShowcaseModel>& Models, const TArray<FString>& Sums, const FString& Folder, const FString& Materials, bool bHomes, bool bLand)
	{
		double Since = FPlatformTime::Seconds();
		const auto Took = [&Since] { const double Now = FPlatformTime::Seconds(), Gone = Now - Since; Since = Now; return Gone; };
		TArray<FMeshDescription> Forms;
		Forms.SetNum(Models.Num());
		ParallelFor(Models.Num(), [&](int32 I) { Describe(Models[I], Forms[I]); });

		TArray<UStaticMesh*> Meshes;
		TMap<FString, UMaterialInterface*> Wear;
		FString Trouble;
		for (int32 I = 0; I < Models.Num(); I++)
		{
			const FShowcaseModel& Model = Models[I];
			UPackage* const Package = CreatePackage(*(Folder / Model.Name));
			UStaticMesh* Mesh = FindObject<UStaticMesh>(Package, *Model.Name);
			// An older model of that name stays on the disk, unread: loading it would build it first, and the others would wait.
			Package->MarkAsFullyLoaded();
			if (!Mesh) Mesh = NewObject<UStaticMesh>(Package, *Model.Name, RF_Public | RF_Standalone);
			Mesh->PreEditChange(nullptr);
			TArray<FStaticMaterial> Slots;
			for (const FString& Slot : Model.Slots)
			{
				UMaterialInterface*& Material = Wear.FindOrAdd(Slot);
				for (const FString& Path : { Folder / TEXT("MI_") + Slot, Materials / TEXT("M_") + Slot, Materials / TEXT("MI_") + Slot })
				{
					if (!Material && FPackageName::DoesPackageExist(Path)) Material = LoadObject<UMaterialInterface>(nullptr, *Path);
				}
				if (!Material) Trouble = FString::Printf(TEXT("no material for %s"), *Slot);
				Slots.Emplace(Material, FName(Slot), FName(Slot));
			}
			Mesh->SetStaticMaterials(Slots);
			Mesh->SetNumSourceModels(1);
			FMeshBuildSettings& Build = Mesh->GetSourceModel(0).BuildSettings;
			Build.bRecomputeNormals = false;
			Build.bRecomputeTangents = true;
			Build.bUseMikkTSpace = true;
			Build.bGenerateLightmapUVs = false;
			Build.bUseFullPrecisionUVs = true;
			Build.bUseHighPrecisionTangentBasis = false;
			Build.bRemoveDegenerates = true;
			Build.bGenerateDistanceFieldAsIfTwoSided = (Model.Flags & FShowcaseModel::TwoSided) != 0;
			// Lumen follows its light through these. 70 cm do for a house, 80 cm for the ground: it is nearly flat, and there is a lot of it;
			// finer ones took over an hour and gigabytes to make. For a house this is two thirds of the work.
			Build.DistanceFieldResolutionScale = (Model.Flags & FShowcaseModel::NoField) ? 0.0f : bLand ? 0.06f : bHomes ? 0.07f : 0.3f;
			Build.MaxLumenMeshCards = 24;
			FMeshNaniteSettings Nanite = Mesh->GetNaniteSettings();
			Nanite.bEnabled = (Model.Flags & FShowcaseModel::Nanite) != 0;
			Nanite.FallbackTarget = ENaniteFallbackTarget::RelativeError;
			// What one lands on is the coarse form below Nanite's: the ground may be 3 cm off.
			Nanite.FallbackRelativeError = (Model.Flags & FShowcaseModel::Precise) ? (bLand ? 0.05f : 0.02f) : 1.0f;
			Nanite.bExplicitTangents = false;
			// Nanite fetches what is near from the disk, and until then draws the coarsest form, which is always in memory: of a house that was a few shreds one sees
			// through. A house takes some 140 KB; with 64 instead of 32 always there, its walls and roofs are whole from the first frame. That is 32 KB for each house.
			if (!bLand && !(Model.Flags & FShowcaseModel::TwoSided) && Model.TriangleSlots.Num() < 25'000) Nanite.TargetMinimumResidencyInKB = 64;
			// Leaves grow as they get fewer, or trees turn bald in the distance.
			if (Model.Flags & FShowcaseModel::TwoSided) Nanite.ShapePreservation = ENaniteShapePreservation::PreserveArea;
			Mesh->SetNaniteSettings(Nanite);
			if (Model.Flags & FShowcaseModel::Solid)
			{
				// Unreal works out what is solid anew each time a model loads. Window frames, gutters and lamps are half of a house's triangles, and nobody lands on them.
				for (int32 Slot = 0; Slot < Model.Slots.Num(); Slot++)
				{
					FMeshSectionInfo Info(Slot);
					Info.bEnableCollision = Model.Slots[Slot] != TEXT("trim") && Model.Slots[Slot] != TEXT("metal") && Model.Slots[Slot] != TEXT("frost");
					Mesh->GetSectionInfoMap().Set(0, Slot, Info);
				}
				Mesh->GetOriginalSectionInfoMap().CopyFrom(Mesh->GetSectionInfoMap());
			}
			Mesh->CreateMeshDescription(0, MoveTemp(Forms[I]));
			// The same model gets the same key, and with it what was worked out for it the last time.
			UStaticMesh::FCommitMeshDescriptionParams How;
			How.bUseHashAsGuid = true;
			Mesh->CommitMeshDescription(0, How);
			Mesh->CreateBodySetup();
			Mesh->GetBodySetup()->CollisionTraceFlag = (Model.Flags & FShowcaseModel::Solid) ? CTF_UseComplexAsSimple : CTF_UseSimpleAsComplex;
			if (Model.Flags & FShowcaseModel::Trunk) Trunk(Model, *Mesh->GetBodySetup());
			Mesh->bAllowCPUAccess = false;
			// Ways for computer players, who don't exist here. They took 330 MB for each square kilometre.
			Mesh->bHasNavigationData = false;
			Mesh->SetNavCollision(nullptr);
			Mesh->SetLightingGuid();
			Meshes.Add(Mesh);
		}
		// All together. PostEditChange would build each model a second time and throw the distance field of the first away.
		// Unreal puts such work in a queue that lets half of its threads in, and only one when little memory is free: then a Mac with ten
		// cores makes one model after the other. Who asks for the errors gets his models made side by side.
		const double Described = Took();
		TArray<FText> Errors;
		UStaticMesh::FBuildParameters How;
		How.bInSilent = true;
		How.bInRebuildUVChannelData = true;
		How.OutErrors = &Errors;
		UStaticMesh::BatchBuild(Meshes, How);
		for (const FText& Error : Errors) UE_LOG(LogShowcase, Warning, TEXT("%s"), *Error.ToString());
		const double Built = Took();
		// What light and shade need is in that queue too. Waiting for it takes it out of there, onto all threads.
		if (GDistanceFieldAsyncQueue) GDistanceFieldAsyncQueue->BlockUntilAllBuildsComplete();
		if (GCardRepresentationAsyncQueue) GCardRepresentationAsyncQueue->BlockUntilAllBuildsComplete();
		const double Shaded = Took();
		for (int32 I = 0; I < Meshes.Num(); I++)
		{
			UStaticMesh* const Mesh = Meshes[I];
			UPackage* const Package = Mesh->GetPackage();
			Package->MarkPackageDirty();
			FSavePackageArgs Args;
			Args.TopLevelFlags = RF_Public | RF_Standalone;
			const FString Path = FPackageName::LongPackageNameToFilename(Package->GetName(), FPackageName::GetAssetPackageExtension());
			if (!UPackage::SavePackage(Package, Mesh, *Path, Args)) Trouble = FString::Printf(TEXT("%s can't be saved"), *Mesh->GetName());
			else FFileHelper::SaveStringToFile(Sums[I], *FPaths::ChangeExtension(Path, TEXT("sum")));
			// The editor would hold every model it ever made in memory: 9 GB for 700 houses. Forget lets those go that are saved and finished.
			Mesh->ClearFlags(RF_Standalone);
		}
		UE_LOG(LogShowcase, Display, TEXT("%d models: %.1f s to read them in, %.1f to build, %.1f for light and shade, %.1f to save."), Meshes.Num(), Described, Built, Shaded, Took());
		return Trouble;
	}
}
#endif

FString UZoomiesShowcaseMaker::MakeModels(const FString& File, const FString& Folder, const FString& Materials, int32 First, int32 Num)
{
#if WITH_EDITOR
	FShowcaseFile From(File);
	if (!From.Num()) return FString::Printf(TEXT("%s can't be read"), *FPaths::GetCleanFilename(File));
	const int32 Last = FMath::Min(First + Num, From.Num());
	// A model whose bytes are the same as last time stays as it is. Raise Maker when this function makes something else of them.
	const bool bHomes = FPaths::GetBaseFilename(File) == TEXT("Homes");
	const bool bLand = FPaths::GetBaseFilename(File) == TEXT("Ground");
	const TCHAR* const Maker = bLand ? TEXT("9") : bHomes ? TEXT("10") : TEXT("7");
	// The same model in an older wrapping: "<its first bytes now> <and then>", so that nobody makes a tree twice because its file got smaller.
	TMap<FString, FString> Once;
	TArray<FString> Lines;
	const FString Older = FPaths::ChangeExtension(File, TEXT("was"));
	if (FPaths::FileExists(Older)) FFileHelper::LoadFileToStringArray(Lines, *Older);
	for (const FString& Line : Lines)
	{
		FString Now, Then;
		if (Line.Split(TEXT(" "), &Now, &Then)) Once.Add(FString::Printf(TEXT("%s-%s"), Maker, *Now), FString::Printf(TEXT("%s-%s"), Maker, *Then.TrimStartAndEnd()));
	}
	TArray<uint8> Bytes;
	FString Trouble;
	int32 Made = 0;
	for (int32 Next = First; Next < Last && Trouble.IsEmpty();)
	{
		TArray<TArray<uint8>> Lot;
		TArray<FString> Sums;
		const int32 Room = AtOnce();
		for (int64 Triangles = 0; Next < Last; Next++)
		{
			FString Name;
			if (!From.Read(Next, Bytes) || !FShowcaseModel::Peek(Bytes, Name)) return FString::Printf(TEXT("%s breaks off at model %d"), *FPaths::GetCleanFilename(File), Next);
			const FString Sum = FString::Printf(TEXT("%s-%s"), Maker, *BytesToHexLower(Bytes.GetData(), 8)); // its size and its checksum, as the file has them
			const FString Asset = FPackageName::LongPackageNameToFilename(Folder / Name, FPackageName::GetAssetPackageExtension());
			const FString Note = FPaths::ChangeExtension(Asset, TEXT("sum"));
			FString Before;
			if (FPaths::FileExists(Asset) && FFileHelper::LoadFileToString(Before, *Note, FFileHelper::EHashOptions::None, FILEREAD_Silent))
			{
				if (Before == Sum) continue;
				const FString* const Was = Once.Find(Sum);
				if (Was && Before == *Was && FFileHelper::SaveStringToFile(Sum, *Note)) continue;
			}
			Triangles += Bytes.Num() / (bHomes ? 3 : 2); // about what a triangle takes, packed
			if (Triangles > Room && !Lot.IsEmpty()) break; // with the next lot
			Lot.Add(MoveTemp(Bytes));
			Sums.Add(Sum);
		}
		if (Lot.IsEmpty()) break;
		TArray<FShowcaseModel> Models;
		Models.SetNum(Lot.Num());
		std::atomic<bool> bDamaged = false;
		ParallelFor(Lot.Num(), [&](int32 I) { if (!Models[I].Load(Lot[I])) bDamaged = true; });
		if (bDamaged) return FString::Printf(TEXT("%s is damaged before model %d"), *FPaths::GetCleanFilename(File), Next);
		Trouble = MakeLot(Models, Sums, Folder, Materials, bHomes, bLand);
		Made += Sums.Num();
		// The editor would hold every model it ever made in memory: 9 GB for 700 houses.
		Forget();
	}
	UE_LOG(LogShowcase, Display, TEXT("%s: models %d to %d of %d, %d made."), *FPaths::GetBaseFilename(File), First + 1, Last, From.Num(), Made);
	return Trouble;
#else
	return TEXT("only in the editor");
#endif
}

void UZoomiesShowcaseMaker::Forget()
{
#if WITH_EDITOR
	CollectGarbage(GARBAGE_COLLECTION_KEEPFLAGS, true);
#endif
}
