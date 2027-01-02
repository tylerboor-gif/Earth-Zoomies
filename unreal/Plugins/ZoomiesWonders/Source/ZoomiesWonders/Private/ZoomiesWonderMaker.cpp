#include "ZoomiesWonderMaker.h"

#include "ZoomiesCoreLog.h"

#if WITH_EDITOR
#include "AssetCompilingManager.h"
#include "Async/ParallelFor.h"
#include "Dom/JsonObject.h"
#include "Engine/StaticMesh.h"
#include "HAL/IConsoleManager.h"
#include "Materials/MaterialInterface.h"
#include "MeshDescription.h"
#include "Misc/FileHelper.h"
#include "Misc/PackageName.h"
#include "Misc/Paths.h"
#include "PhysicsEngine/BodySetup.h"
#include "Serialization/JsonReader.h"
#include "Serialization/JsonSerializer.h"
#include "StaticMeshAttributes.h"
#include "StaticMeshCompiler.h"
#include "UObject/Package.h"
#include "UObject/SavePackage.h"

namespace WonderShapes
{
	constexpr int32 AtOnce = 1500000; // triangles that are built together: a Mac with 16 GB has to hold them

	/** As much of glTF as our own exporter writes: one file of numbers beside it, one primitive in each mesh, nothing interleaved. */
	struct FFile
	{
		TSharedPtr<FJsonObject> Root;
		TArray<uint8> Bytes;
		TMap<FString, TSharedPtr<FJsonObject>> Shapes;

		bool Open(const FString& Path)
		{
			FString Text;
			if (!FFileHelper::LoadFileToString(Text, *Path) || !FJsonSerializer::Deserialize(TJsonReaderFactory<>::Create(Text), Root) || !Root) return false;
			const TArray<TSharedPtr<FJsonValue>>* Buffers = nullptr;
			if (!Root->TryGetArrayField(TEXT("buffers"), Buffers) || Buffers->Num() != 1) return false;
			if (!FFileHelper::LoadFileToArray(Bytes, *(FPaths::GetPath(Path) / (*Buffers)[0]->AsObject()->GetStringField(TEXT("uri"))))) return false;
			for (const TSharedPtr<FJsonValue>& Mesh : Root->GetArrayField(TEXT("meshes")))
			{
				Shapes.Add(Mesh->AsObject()->GetStringField(TEXT("name")), Mesh->AsObject()->GetArrayField(TEXT("primitives"))[0]->AsObject());
			}
			return true;
		}

		/** One list of numbers, whatever they were stored as. Whole numbers count as shares of their largest. */
		bool Read(int32 Index, TArray<float>& Into, int32& Width) const
		{
			const TSharedPtr<FJsonObject> List = Root->GetArrayField(TEXT("accessors"))[Index]->AsObject();
			const FString Kind = List->GetStringField(TEXT("type"));
			Width = Kind == TEXT("SCALAR") ? 1 : Kind == TEXT("VEC2") ? 2 : Kind == TEXT("VEC3") ? 3 : 4;
			const int32 Stored = List->GetIntegerField(TEXT("componentType")), Num = List->GetIntegerField(TEXT("count")) * Width;
			const int32 Size = Stored == 5126 || Stored == 5125 ? 4 : Stored == 5123 ? 2 : 1;
			const int64 At = Start(List);
			if (At < 0 || At + int64(Num) * Size > Bytes.Num()) return false;
			Into.SetNumUninitialized(Num);
			const uint8* From = Bytes.GetData() + At;
			if (Stored == 5126) FMemory::Memcpy(Into.GetData(), From, Num * 4);
			else for (int32 I = 0; I < Num; ++I) Into[I] = Size == 2 ? reinterpret_cast<const uint16*>(From)[I] / 65535.0f : From[I] / 255.0f;
			return true;
		}

		bool ReadCorners(int32 Index, TArray<uint32>& Into) const
		{
			const TSharedPtr<FJsonObject> List = Root->GetArrayField(TEXT("accessors"))[Index]->AsObject();
			const int32 Stored = List->GetIntegerField(TEXT("componentType")), Num = List->GetIntegerField(TEXT("count"));
			const int32 Size = Stored == 5125 ? 4 : Stored == 5123 ? 2 : 1;
			const int64 At = Start(List);
			if (At < 0 || At + int64(Num) * Size > Bytes.Num()) return false;
			Into.SetNumUninitialized(Num);
			const uint8* From = Bytes.GetData() + At;
			for (int32 I = 0; I < Num; ++I) Into[I] = Size == 4 ? reinterpret_cast<const uint32*>(From)[I] : Size == 2 ? reinterpret_cast<const uint16*>(From)[I] : From[I];
			return true;
		}

		int64 Start(const TSharedPtr<FJsonObject>& List) const
		{
			const TSharedPtr<FJsonObject> View = Root->GetArrayField(TEXT("bufferViews"))[List->GetIntegerField(TEXT("bufferView"))]->AsObject();
			double One = 0, Two = 0;
			View->TryGetNumberField(TEXT("byteOffset"), One);
			List->TryGetNumberField(TEXT("byteOffset"), Two);
			return static_cast<int64>(One + Two);
		}

		int32 CountTriangles(const FString& Name) const
		{
			const TSharedPtr<FJsonObject>* Shape = Shapes.Find(Name);
			return Shape ? Root->GetArrayField(TEXT("accessors"))[(*Shape)->GetIntegerField(TEXT("indices"))]->AsObject()->GetIntegerField(TEXT("count")) / 3 : 0;
		}

		/** Safe off the game thread. glTF has x east, y up, z south in metres; Unreal X east, Y south, Z up in centimetres. */
		bool Describe(const FString& Name, FMeshDescription& Mesh) const
		{
			const TSharedPtr<FJsonObject>* Shape = Shapes.Find(Name);
			if (!Shape) return false;
			const TSharedPtr<FJsonObject> Has = (*Shape)->GetObjectField(TEXT("attributes"));
			TArray<float> Places, Ways, Paint, Sheets[3];
			TArray<uint32> Corners;
			int32 Width = 0, PaintWidth = 0, NumSheets = 0;
			if (!Read(Has->GetIntegerField(TEXT("POSITION")), Places, Width) || !Read(Has->GetIntegerField(TEXT("NORMAL")), Ways, Width) || !ReadCorners((*Shape)->GetIntegerField(TEXT("indices")), Corners)) return false;
			for (int32 Sheet = 0; Sheet < 3; ++Sheet)
			{
				const FString Field = FString::Printf(TEXT("TEXCOORD_%d"), Sheet);
				if (!Has->HasField(Field)) continue;
				if (!Read(Has->GetIntegerField(Field), Sheets[Sheet], Width)) return false;
				NumSheets = Sheet + 1;
			}
			if (Has->HasField(TEXT("COLOR_0")) && !Read(Has->GetIntegerField(TEXT("COLOR_0")), Paint, PaintWidth)) return false;

			FStaticMeshAttributes Attributes(Mesh);
			Attributes.Register();
			const int32 Num = Places.Num() / 3, Triangles = Corners.Num() / 3;
			if (Ways.Num() != Num * 3) return false;
			Mesh.ReserveNewVertices(Num);
			Mesh.ReserveNewVertexInstances(Num);
			Mesh.ReserveNewTriangles(Triangles);
			Mesh.ReserveNewEdges(Triangles * 3);
			TVertexAttributesRef<FVector3f> Positions = Attributes.GetVertexPositions();
			TVertexInstanceAttributesRef<FVector3f> Normals = Attributes.GetVertexInstanceNormals();
			TVertexInstanceAttributesRef<FVector2f> UVs = Attributes.GetVertexInstanceUVs();
			TVertexInstanceAttributesRef<FVector4f> Colors = Attributes.GetVertexInstanceColors();
			UVs.SetNumChannels(FMath::Max(1, NumSheets));

			// Corners in the same place become one vertex, or Nanite tears the seams apart when it simplifies.
			TMap<FVector3f, FVertexID> Welded;
			Welded.Reserve(Num);
			for (int32 I = 0; I < Num; ++I)
			{
				const FVector3f At(Places[I * 3] * 100, Places[I * 3 + 2] * 100, Places[I * 3 + 1] * 100);
				FVertexID* Found = Welded.Find(At);
				if (!Found)
				{
					const FVertexID New = Mesh.CreateVertex();
					Positions[New] = At;
					Found = &Welded.Add(At, New);
				}
				const FVertexInstanceID Corner = Mesh.CreateVertexInstance(*Found);
				Normals[Corner] = FVector3f(Ways[I * 3], Ways[I * 3 + 2], Ways[I * 3 + 1]).GetSafeNormal(UE_SMALL_NUMBER, FVector3f::UpVector);
				for (int32 Sheet = 0; Sheet < NumSheets; ++Sheet)
				{
					if (Sheets[Sheet].Num() == Num * 2) UVs.Set(Corner, Sheet, FVector2f(Sheets[Sheet][I * 2], Sheets[Sheet][I * 2 + 1]));
				}
				// Unreal makes sRGB bytes of these, and the material reads the bytes as they are. Undone here, so that it reads the file's numbers.
				const auto Byte = [&Paint, PaintWidth, I](int32 Part) { return static_cast<uint8>(FMath::RoundToInt(FMath::Clamp(Paint[I * PaintWidth + Part], 0.0f, 1.0f) * 255)); };
				Colors[Corner] = PaintWidth >= 3 && Paint.Num() == Num * PaintWidth ? FVector4f(FLinearColor(FColor(Byte(0), Byte(1), Byte(2), 255))) : FVector4f(1, 1, 1, 1);
			}
			const FPolygonGroupID Group = Mesh.CreatePolygonGroup();
			Attributes.GetPolygonGroupMaterialSlotNames()[Group] = TEXT("Look");
			for (int32 Triangle = 0; Triangle < Triangles; ++Triangle)
			{
				FVertexInstanceID Three[3];
				for (int32 K = 0; K < 3; ++K)
				{
					if (Corners[Triangle * 3 + K] >= static_cast<uint32>(Num)) return false;
					Three[K] = FVertexInstanceID(Corners[Triangle * 3 + K]);
				}
				const FVertexID A = Mesh.GetVertexInstanceVertex(Three[0]), B = Mesh.GetVertexInstanceVertex(Three[1]), C = Mesh.GetVertexInstanceVertex(Three[2]);
				if (A == B || B == C || C == A) continue;
				Mesh.CreateTriangle(Group, Three);
			}
			return true;
		}
	};

	void Dress(UStaticMesh& Mesh, const FZoomiesWonderShape& Shape, FMeshDescription&& Form)
	{
		const float Across = static_cast<float>(Form.ComputeBoundingBox().GetSize().GetMax()) / 100; // metres, before it is scaled
		TArray<FStaticMaterial> Slots;
		Slots.Emplace(Shape.Look, FName(TEXT("Look")), FName(TEXT("Look")));
		Mesh.SetStaticMaterials(Slots);
		Mesh.SetNumSourceModels(1);
		FMeshBuildSettings& Build = Mesh.GetSourceModel(0).BuildSettings;
		Build.bRecomputeNormals = false;
		Build.bRecomputeTangents = true;
		Build.bUseMikkTSpace = true;
		Build.bGenerateLightmapUVs = false;
		Build.bUseFullPrecisionUVs = true;
		Build.bRemoveDegenerates = true;
		Build.bGenerateDistanceFieldAsIfTwoSided = Shape.bThin;
		// Lumen follows its light through these fields. They are the slowest part by far, so only what is large enough to throw light or keep it out gets one.
		const bool bField = !Shape.bLeaf && !Shape.bClear && Across * Shape.Largest > 2;
		const float Cell = FMath::Clamp(Across / 90, 0.1f, 1.0f); // metres; Unreal's own are 5 cm
		Build.DistanceFieldResolutionScale = bField ? 0.05f / Cell : 0;
		FMeshNaniteSettings Nanite = Mesh.GetNaniteSettings();
		Nanite.bEnabled = !Shape.bClear;
		// What he lands on is the coarse form below Nanite's. 2 cm off at most; the number is in hundredths of the shape.
		Nanite.FallbackTarget = ENaniteFallbackTarget::RelativeError;
		Nanite.FallbackRelativeError = Shape.bSolid ? FMath::Clamp(2 / FMath::Max(Across * Shape.Largest, 0.01f), 0.002f, 1.0f) : 1.0f;
		Nanite.bExplicitTangents = false;
		// Leaves grow as they get fewer, or trees turn bald in the distance.
		if (Shape.bLeaf) Nanite.ShapePreservation = ENaniteShapePreservation::PreserveArea;
		Mesh.SetNaniteSettings(Nanite);
		Mesh.CreateMeshDescription(0, MoveTemp(Form));
		// The same shape gets the same key, and with it what was worked out for it the last time.
		UStaticMesh::FCommitMeshDescriptionParams How;
		How.bUseHashAsGuid = true;
		Mesh.CommitMeshDescription(0, How);
		Mesh.CreateBodySetup();
		Mesh.GetBodySetup()->CollisionTraceFlag = Shape.bSolid ? CTF_UseComplexAsSimple : CTF_UseSimpleAsComplex;
		Mesh.bAllowCPUAccess = false;
		Mesh.bHasNavigationData = false;
		Mesh.SetNavCollision(nullptr);
		Mesh.SetLightingGuid();
	}
}
#endif

FString UZoomiesWonderMaker::MakeShapes(const FString& File, const FString& Folder, const TArray<FZoomiesWonderShape>& Shapes)
{
#if WITH_EDITOR
	using namespace WonderShapes;
	FFile From;
	if (!From.Open(File)) return FString::Printf(TEXT("%s can't be read"), *FPaths::GetCleanFilename(File));
	for (int32 First = 0; First < Shapes.Num();)
	{
		int32 Last = First;
		for (int32 Triangles = 0; Last < Shapes.Num(); ++Last)
		{
			const int32 More = From.CountTriangles(Shapes[Last].Name);
			if (Last > First && Triangles + More > AtOnce) break;
			Triangles += More;
		}
		TArray<FMeshDescription> Forms;
		TArray<bool> Good;
		Forms.SetNum(Last - First);
		Good.SetNumZeroed(Last - First);
		ParallelFor(Last - First, [&](int32 I) { Good[I] = From.Describe(Shapes[First + I].Name, Forms[I]); });
		TArray<UStaticMesh*> Meshes;
		for (int32 I = 0; I < Forms.Num(); ++I)
		{
			const FZoomiesWonderShape& Shape = Shapes[First + I];
			if (!Good[I]) return FString::Printf(TEXT("%s can't be read from %s"), *Shape.Name, *FPaths::GetCleanFilename(File));
			UPackage* const Package = CreatePackage(*(Folder / Shape.Name));
			Package->FullyLoad();
			UStaticMesh* Mesh = FindObject<UStaticMesh>(Package, *Shape.Name);
			if (!Mesh) Mesh = NewObject<UStaticMesh>(Package, *Shape.Name, RF_Public | RF_Standalone);
			Mesh->PreEditChange(nullptr);
			Dress(*Mesh, Shape, MoveTemp(Forms[I]));
			Meshes.Add(Mesh);
		}
		// All together. PostEditChange would build each shape a second time and throw the distance field of the first away.
		UStaticMesh::FBuildParameters How;
		How.bInSilent = true;
		How.bInRebuildUVChannelData = true;
		{
			// Without a window Unreal builds one after another, unless it is told otherwise. This way every core has one.
			IConsoleVariable* const Together = IConsoleManager::Get().FindConsoleVariable(TEXT("Editor.AsyncStaticMeshCompilation"));
			const int32 Before = Together ? Together->GetInt() : 0;
			if (Together) Together->Set(1, ECVF_SetByCode);
			UStaticMesh::BatchBuild(Meshes, How);
			FStaticMeshCompilingManager::Get().FinishCompilation(Meshes);
			if (Together) Together->Set(Before, ECVF_SetByCode);
			// Now the distance fields, which Unreal leaves for later. It forgets them when a mesh is put away, and then makes them while he flies.
			const TArray<UObject*> Things(Meshes);
			FAssetCompilingManager::Get().FinishCompilationForObjects(Things);
		}
		for (UStaticMesh* const Mesh : Meshes)
		{
			UPackage* const Package = Mesh->GetPackage();
			Package->MarkPackageDirty();
			FSavePackageArgs Args;
			Args.TopLevelFlags = RF_Public | RF_Standalone;
			if (!UPackage::SavePackage(Package, Mesh, *FPackageName::LongPackageNameToFilename(Package->GetName(), FPackageName::GetAssetPackageExtension()), Args)) return FString::Printf(TEXT("%s can't be saved"), *Mesh->GetName());
		}
		UE_LOG(LogZoomies, Display, TEXT("Earth Zoomies: %s, %d of %d shapes"), *FPaths::GetBaseFilename(File), Last, Shapes.Num());
		First = Last;
	}
	return FString();
#else
	return TEXT("only in the editor");
#endif
}
