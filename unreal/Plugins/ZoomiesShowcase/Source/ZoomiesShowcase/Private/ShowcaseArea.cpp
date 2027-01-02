#include "ShowcaseArea.h"

#include "Algo/Sort.h"
#include "Async/Async.h"
#include "Components/InstancedStaticMeshComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Engine/AssetManager.h"
#include "Engine/CollisionProfile.h"
#include "Engine/StaticMesh.h"
#include "Engine/StreamableManager.h"
#include "Engine/World.h"
#include "GameFramework/PlayerController.h"
#include "HAL/IConsoleManager.h"
#include "HAL/PlatformMemory.h"
#include "PhysicsEngine/BodySetup.h"
#include "RenderUtils.h"
#include "ShowcaseFile.h"
#include "ShowcaseLayout.h"
#include "StaticMeshResources.h"
#include "Templates/Greater.h"
#include "UObject/StrongObjectPtr.h"
#include "ZoomiesEarth.h"
#include "ZoomiesShowcaseLog.h"
#include "ZoomiesStage.h"
#include "ZoomiesWork.h"

#include <atomic>

namespace
{
	const TCHAR* const Folder = TEXT("/ZoomiesShowcase/Models");
	const double RegrowAfter = 32.0, RegrowEvery = 1.5; // seconds
	const int32 RegrowSteps = 9;
	const int32 PatchCells = FShowcaseLawn::EdgeCells; // cells on a side of one patch of lawn
	const int32 PatchReach = 7;      // patches drawn on each side of the player's own
	const int32 SowPerFrame = 3;

	/** Wind only close to the eye, and the shadows of what moves stay as they are: drawing them again each frame would cost more than the wind. */
	void Sway(UStaticMeshComponent& Component, int32 Reach)
	{
		Component.SetWorldPositionOffsetDisableDistance(Reach);
		Component.ShadowCacheInvalidationBehavior = EShadowCacheInvalidationBehavior::Rigid;
	}

	TAutoConsoleVariable<int32> Lean(TEXT("zoomies.TestAreaLean"), 2, TEXT("1 lets go of second copies of the models in memory once they stand, 2 also of the coarse form that Nanite never draws"));

	/** Lets go of the shape that one can touch. Unreal makes one for every model it loads, and makes it again when something solid needs it. */
	void Soften(const UStaticMesh* Mesh)
	{
		if (UBodySetup* const Body = Mesh ? Mesh->GetBodySetup() : nullptr; Body && Body->bCreatedPhysicsMeshes) Body->ClearPhysicsMeshes();
	}

	/** Played from the editor, Unreal keeps a second copy of what the graphics card and the physics have already, for people who edit. A packaged game doesn't. */
	void Slim(UStaticMesh& Mesh, bool bHouse, int64& Corners, int64& Triangles)
	{
#if WITH_EDITOR
		if (Mesh.IsCompiling()) return;
		if (FStaticMeshRenderData* const Data = Mesh.GetRenderData(); Data && Data->IsInitialized())
		{
			for (FStaticMeshLODResources& Level : Data->LODResources)
			{
				Level.VertexBuffers.StaticMeshVertexBuffer.CleanUp();
				// A house keeps its corners: when he comes near, Unreal works out from them what is solid, and doesn't notice that they are gone.
				if (!bHouse) Level.VertexBuffers.PositionVertexBuffer.CleanUp();
				else Corners += Level.VertexBuffers.PositionVertexBuffer.GetNumVertices() * sizeof(FVector3f);
				Triangles += int64(Level.IndexBuffer.GetNumIndices()) * (Level.IndexBuffer.Is32Bit() ? 4 : 2);
				Level.VertexBuffers.ColorVertexBuffer.CleanUp();
			}
		}
		if (UBodySetup* const Body = Mesh.GetBodySetup(); Body && Body->bCreatedPhysicsMeshes) Body->CookedFormatData.FlushData();
#endif
		// Nanite draws from pages of its own. What lies beside them on the graphics card is for computers without Nanite, and the physics has made its own from it.
		if (Lean.GetValueOnGameThread() < 2 || !Mesh.HasValidNaniteData() || !UseNanite(GMaxRHIShaderPlatform)) return;
		if (FStaticMeshRenderData* const Data = Mesh.GetRenderData(); Data && Data->IsInitialized())
		{
			for (int32 I = 0; I < Data->LODResources.Num(); I++)
			{
				Data->LODVertexFactories[I].ReleaseResources();
				FStaticMeshLODResources& Level = Data->LODResources[I];
				BeginReleaseResource(&Level.IndexBuffer);
				BeginReleaseResource(&Level.DepthOnlyIndexBuffer);
				BeginReleaseResource(&Level.VertexBuffers.StaticMeshVertexBuffer);
				BeginReleaseResource(&Level.VertexBuffers.PositionVertexBuffer);
				BeginReleaseResource(&Level.VertexBuffers.ColorVertexBuffer);
				if (Level.AdditionalIndexBuffers)
				{
					BeginReleaseResource(&Level.AdditionalIndexBuffers->ReversedIndexBuffer);
					BeginReleaseResource(&Level.AdditionalIndexBuffers->WireframeIndexBuffer);
					BeginReleaseResource(&Level.AdditionalIndexBuffers->ReversedDepthOnlyIndexBuffer);
				}
			}
		}
	}

	/** All pieces together get this many seconds of a frame, or this part of a slow one. */
	const double PerFrame = 0.004, PerSecond = 0.15;
	/** The same on a trip, where nobody flies by hand. */
	const double PerFrameAway = 0.010, PerSecondAway = 0.3;
}

/** Gets the solid shapes of houses ready beside the game, in their order. That is most of the work, 5 ms for each house. Until bDone nobody else may touch the shapes that aren't ready. */
struct FShowcaseShapes
{
	TArray<TStrongObjectPtr<UBodySetup>> Bodies; // some are null
	int32 Count = 0;
	std::atomic<int32> Ready = 0;
	std::atomic<bool> bStop = false, bDone = false;
	TSharedPtr<FShowcaseShapes, ESPMode::ThreadSafe> Before; // has to end first
};

// Buildings, ground and ponds belong to one piece. Trees, cars and everything small are the same models everywhere.
FString AShowcaseArea::PathOf(const FString& Model, bool bOwn) const
{
	return FString::Printf(TEXT("%s/%s/%s.%s"), Folder, bOwn ? *Piece : TEXT("Shared"), *Model, *Model);
}

FString AShowcaseArea::PathOf(int32 Index) const
{
	using EKind = FShowcaseLayout::EKind;
	const FShowcaseLayout::FGroup& Group = Layout->Groups[Index];
	return PathOf(Group.Model, Group.Kind == EKind::Ground || Group.Kind == EKind::House || Group.Kind == EKind::Water);
}

bool AShowcaseArea::FromKey(uint64 Key, int32& Group, int32& Copy) const
{
	Group = int32((Key >> 24) & 0xffff) - 1;
	Copy = int32(Key & 0xffffff) - 1;
	return (Key >> 40) == ((uint64(0x5a) << 16) | Number) && Copies.IsValidIndex(Group) && Copies[Group].IsValid() && Layout->Groups[Group].Copies.IsValidIndex(Copy);
}

AShowcaseArea::AShowcaseArea()
{
	PrimaryActorTick.bCanEverTick = true;
	RootComponent = CreateDefaultSubobject<USceneComponent>(TEXT("Root"));
	RootComponent->SetMobility(EComponentMobility::Movable);
	CreateDefaultSubobject<UZoomiesBreakableComponent>(TEXT("Breakable"));
}

void AShowcaseArea::Begin(TSharedRef<const FShowcaseLayout> InHead, const FString& InFiles, const FString& InPiece)
{
	Layout = InHead;
	Files = InFiles;
	Piece = InPiece;
	Began = FPlatformTime::Seconds();
	TArray<FString> Steps;
	Piece.ParseIntoArray(Steps, TEXT("_"));
	if (Steps.Num() == 3) Number = uint16(((FCString::Atoi(*Steps[1]) + 128) & 255) << 8 | ((FCString::Atoi(*Steps[2]) + 128) & 255));
	Place();
	// Beside the game: a piece has some 50,000 things standing on it.
	Async(EAsyncExecution::Thread, [Self = TWeakObjectPtr<AShowcaseArea>(this), File = Files / TEXT("layout.bin")]
	{
		const TSharedRef<FShowcaseLayout> Read = MakeShared<FShowcaseLayout>();
		const bool bGood = Read->Load(File);
		AsyncTask(ENamedThreads::GameThread, [Self, Read, bGood, File]
		{
			if (!bGood) UE_LOG(LogShowcase, Warning, TEXT("Can't read %s"), *File);
			if (AShowcaseArea* const Area = Self.Get(); Area && !Area->bLeaving) Area->LoadModels(bGood ? TSharedPtr<const FShowcaseLayout>(Read) : nullptr);
		});
	});
}

void AShowcaseArea::LoadModels(TSharedPtr<const FShowcaseLayout> Whole)
{
	if (!Whole)
	{
		bReady = true; // nothing will stand here, but nobody waits for it either
		return;
	}
	Layout = Whole;
	Copies.SetNum(Layout->Groups.Num());
	HouseParts.SetNum(Layout->Houses.Num());
	for (int32 I = 0; I < Layout->Houses.Num(); I++)
	{
		HouseByKey.Add(Layout->Houses[I].Key, I);
		HouseByModel.Add(Layout->Houses[I].Model, I);
	}
	Waiting.SetNum(Layout->Groups.Num());
	for (int32 I = 0; I < Waiting.Num(); I++) Waiting[I] = I;
	if (UZoomiesBreakEvents* const Events = UZoomiesBreakEvents::Get(this))
	{
		Events->OnCrater.AddUObject(this, &AShowcaseArea::Flatten);
		Events->OnAskGrass.AddUObject(this, &AShowcaseArea::TellGrass);
	}
	TSet<FSoftObjectPath> Paths;
	for (int32 I = 0; I < Layout->Groups.Num(); I++) Paths.Add(FSoftObjectPath(PathOf(I)));
	for (const TCHAR* const Blades : { TEXT("Lawn"), TEXT("Rough"), TEXT("LawnEdge") }) Paths.Add(FSoftObjectPath(PathOf(Blades, false)));
	if (bClose) ReadLawn();
	Loading = UAssetManager::GetStreamableManager().RequestAsyncLoad(Paths.Array(), FStreamableDelegate(), FStreamableManager::AsyncLoadHighPriority);
	UE_LOG(LogShowcase, Display, TEXT("%s: loading %d models for %d groups and %d buildings."), *Piece, Paths.Num(), Layout->Groups.Num(), Layout->Houses.Num());
}

void AShowcaseArea::SetClose(bool bNear, const FVector& Around)
{
	if (bNear == bClose || bLeaving) return;
	bClose = bNear;
	Turning = Solids;
	Turned = TurnedMany = TurnedLongest = 0.0;
	TurnedFrom = FPlatformTime::Seconds();
	if (bClose)
	{
		// What is next to him first: it is taken from the end.
		const auto Away = [&](const TWeakObjectPtr<UStaticMeshComponent>& One) { return One.IsValid() ? One->Bounds.GetBox().ComputeSquaredDistanceToPoint(Around) : 0.0; };
		Algo::SortBy(Turning, Away, TGreater<>());
		const TSharedRef<FShowcaseShapes, ESPMode::ThreadSafe> New = MakeShared<FShowcaseShapes, ESPMode::ThreadSafe>();
		for (int32 I = Turning.Num() - 1; I >= 0; I--)
		{
			UStaticMeshComponent* const Part = Turning[I].Get();
			New->Bodies.Emplace(Part && HouseOf.Contains(Part) && Part->GetStaticMesh() ? Part->GetStaticMesh()->GetBodySetup() : nullptr);
		}
		New->Count = New->Bodies.Num();
		if (Shapes && !Shapes->bDone) New->Before = Shapes;
		Shapes = New;
		Async(EAsyncExecution::Thread, [New = Shapes]() mutable
		{
			while (New->Before && !New->Before->bDone) FPlatformProcess::Sleep(0.002f);
			for (const TStrongObjectPtr<UBodySetup>& Body : New->Bodies)
			{
				if (New->bStop) break;
				if (Body) Body->CreatePhysicsMeshes();
				New->Ready++;
			}
			New->bDone = true;
			AsyncTask(ENamedThreads::GameThread, [New = MoveTemp(New)] { New->Bodies.Empty(); New->Before.Reset(); });
		});
		ReadLawn();
		return;
	}
	if (Shapes) Shapes->bStop = true;
	Lawn.Reset();
	for (const FPatch& Patch : Patches) for (const TWeakObjectPtr<UInstancedStaticMeshComponent>& Blades : Patch.Blades) if (Blades.IsValid()) Blades->DestroyComponent();
	Patches.Reset();
	Sown.Reset();
	Centre = FIntPoint(MAX_int32, MAX_int32);
}

void AShowcaseArea::ReadLawn()
{
	if (Layout->LawnAt == 0) return; // comes with the rest
	Async(EAsyncExecution::Thread, [Self = TWeakObjectPtr<AShowcaseArea>(this), File = Files / TEXT("layout.bin"), At = Layout->LawnAt]
	{
		const TSharedRef<FShowcaseLawn> Read = MakeShared<FShowcaseLawn>();
		const bool bGood = Read->Load(File, At);
		AsyncTask(ENamedThreads::GameThread, [Self, Read, bGood]
		{
			if (AShowcaseArea* const Area = Self.Get(); Area && bGood && Area->bClose && !Area->bLeaving) Area->Lawn = Read;
		});
	});
}

void AShowcaseArea::Turn(double Until)
{
	if (Turning.IsEmpty() || (!bClose && Shapes && !Shapes->bDone)) return;
	FZoomiesWork Work(TEXT("test area: solid or not"));
	const double From = FPlatformTime::Seconds();
	while (!Turning.IsEmpty() && FPlatformTime::Seconds() < Until && (!bClose || Shapes->Count - Turning.Num() < Shapes->Ready))
	{
		UStaticMeshComponent* const Part = Turning.Pop(EAllowShrinking::No).Get();
		if (!Part) continue;
		const bool bSolid = bClose && Part->GetVisibleFlag(); // a broken house is hidden, and its rubble lies there instead
		const double Before = FPlatformTime::Seconds();
		Part->SetCollisionEnabled(bSolid ? ECollisionEnabled::QueryAndPhysics : ECollisionEnabled::NoCollision);
		if (Part->IsA<UInstancedStaticMeshComponent>()) TurnedMany += FPlatformTime::Seconds() - Before;
		TurnedLongest = FMath::Max(TurnedLongest, FPlatformTime::Seconds() - Before);
		UStaticMesh* const Mesh = Part->GetStaticMesh();
		if (!Mesh || !HouseOf.Contains(Part)) continue; // trees, cars and the like belong to all pieces together
		if (!bClose) Soften(Mesh);
#if WITH_EDITOR
		else if (UBodySetup* const Body = Mesh->GetBodySetup()) Body->CookedFormatData.FlushData();
#endif
	}
	Turned += FPlatformTime::Seconds() - From;
	if (Turning.IsEmpty()) UE_LOG(LogShowcase, Display, TEXT("%s: %s, %.0f ms of work, %.0f of it for trees and other copies, %.1f at most for one, in %.1f s."), *Piece, bClose ? TEXT("solid") : TEXT("only to be seen"), Turned * 1000.0, TurnedMany * 1000.0, TurnedLongest * 1000.0, FPlatformTime::Seconds() - TurnedFrom);
}

void AShowcaseArea::Place()
{
	if (const UZoomiesEarth* const Earth = UZoomiesEarth::Get(this); Earth && Layout) SetActorTransform(Earth->PlaceToWorld(Layout->Lon, Layout->Lat, Layout->Altitude), false, nullptr, ETeleportType::TeleportPhysics);
}

float AShowcaseArea::GetProgress() const
{
	if (bReady) return 1.0f;
	const float Loaded = Loading ? Loading->GetProgress() : 0.0f;
	return 0.7f * Loaded + (Layout && !Layout->Groups.IsEmpty() ? 0.3f * (Layout->Groups.Num() - Waiting.Num()) / Layout->Groups.Num() : 0.0f);
}

void AShowcaseArea::Tick(float Seconds)
{
	Super::Tick(Seconds);
	// Shared by the pieces, as two may be at work in the same frame.
	static uint64 Frame = 0;
	static double Until = 0.0;
	if (Frame != GFrameCounter)
	{
		Frame = GFrameCounter;
		const UZoomiesStage* const Stage = UZoomiesStage::Get(this);
		const bool bTrip = Stage && Stage->GetStage() == EZoomiesStage::Travel;
		Until = FPlatformTime::Seconds() + (bTrip ? FMath::Max(PerFrameAway, Seconds * PerSecondAway) : FMath::Max(PerFrame, Seconds * PerSecond));
	}
	if (bLeaving)
	{
		FZoomiesWork Work(TEXT("test area: taking models down"));
		TArray<TObjectPtr<USceneComponent>> Parts = RootComponent->GetAttachChildren();
		while (!Parts.IsEmpty() && FPlatformTime::Seconds() < Until) Parts.Pop()->DestroyComponent();
		if (Parts.IsEmpty()) Destroy();
		return;
	}
	if (!bReady)
	{
		if (!Loading || !Loading->HasLoadCompleted()) return;
		if (FilesAfter == 0.0) FilesAfter = FPlatformTime::Seconds() - Began;
		FZoomiesWork Work(TEXT("test area: putting models up"));
		// In their order, ground first, but nothing waits for a model that Unreal is still working on.
		int32 Left = 0;
		for (int32 I = 0; I < Waiting.Num(); I++)
		{
			if (FPlatformTime::Seconds() < Until && !IsBusy(Waiting[I])) Stand(Waiting[I]);
			else Waiting[Left++] = Waiting[I];
		}
		Waiting.SetNum(Left);
		Told -= Seconds;
		if (Left > 0)
		{
			if (Told <= 0.0f)
			{
				Told = 10.0f;
				UE_LOG(LogShowcase, Display, TEXT("%s: %d of %d groups stand."), *Piece, Layout->Groups.Num() - Left, Layout->Groups.Num());
			}
			return;
		}
		bReady = true;
		TArray<uint64> Keys;
		HouseByKey.GetKeys(Keys);
		if (UZoomiesBreakEvents* const Events = UZoomiesBreakEvents::Get(this)) Events->TargetsLoaded(this, Keys);
		UE_LOG(LogShowcase, Display, TEXT("%s stands after %.1f s, its files were there after %.1f, %llu MB free."), *Piece, FPlatformTime::Seconds() - Began, FilesAfter, FPlatformMemory::GetStats().AvailablePhysical >> 20);
		// Not before the graphics card has its copy.
		Drawn.BeginFence();
	}
	if (Slimmed < Kept.Num() && Lean.GetValueOnGameThread() > 0 && Drawn.IsFenceComplete() && (!Shapes || Shapes->bDone))
	{
		FZoomiesWork Work(TEXT("test area: second copies"));
		const FString Own = FString::Printf(TEXT("%s/%s/"), Folder, *Piece);
		for (; Slimmed < Kept.Num() && FPlatformTime::Seconds() < Until; Slimmed++)
		{
			UStaticMesh* const Mesh = Cast<UStaticMesh>(Kept[Slimmed]);
			if (!Mesh || !Mesh->GetPathName().StartsWith(Own)) continue;
			const bool bHouse = HouseByModel.Contains(Mesh->GetName());
			Slim(*Mesh, bHouse, KeptCorners, KeptTriangles);
			if (!bClose && bHouse) Soften(Mesh);
		}
		if (Slimmed == Kept.Num()) UE_LOG(LogShowcase, Display, TEXT("%s: second copies let go, %.0f MB of corners and %.0f of triangles kept."), *Piece, KeptCorners / 1048576.0, KeptTriangles / 1048576.0);
	}
	Turn(Until);
	Grow();
}

bool AShowcaseArea::IsBusy(int32 Index) const
{
#if WITH_EDITOR
	// Played from the editor, Unreal finishes each model in the background after loading it, and stops the game for any that is put up sooner.
	const UStaticMesh* const Mesh = Cast<UStaticMesh>(FSoftObjectPath(PathOf(Index)).ResolveObject());
	return Mesh && Mesh->IsCompiling();
#else
	return false;
#endif
}

void AShowcaseArea::Stand(int32 Index)
{
	using EKind = FShowcaseLayout::EKind;
	const FShowcaseLayout::FGroup& Group = Layout->Groups[Index];
	UStaticMesh* const Mesh = Cast<UStaticMesh>(FSoftObjectPath(PathOf(Index)).ResolveObject());
	if (!Mesh)
	{
		UE_LOG(LogShowcase, Warning, TEXT("Missing: %s"), *PathOf(Index));
		return;
	}
	Kept.AddUnique(Mesh);
	const bool bMany = Group.Copies.Num() > 1 || Group.Kind == EKind::Tree || Group.Kind == EKind::Car || Group.Kind == EKind::Prop || Group.Kind == EKind::Fence || Group.Kind == EKind::Kit;
	UStaticMeshComponent* const Component = bMany ? NewObject<UInstancedStaticMeshComponent>(this) : NewObject<UStaticMeshComponent>(this);
	Component->SetMobility(EComponentMobility::Movable);
	Component->SetStaticMesh(Mesh);
	Component->SetupAttachment(RootComponent);
	Component->SetCollisionProfileName(UCollisionProfile::BlockAll_ProfileName);
	Component->SetGenerateOverlapEvents(false); // nobody listens, and Unreal would look for them each time it becomes solid
	Component->bAffectDistanceFieldLighting = true;
	Component->bCastContactShadow = Group.Kind != EKind::Ground; // flat ground would shade itself: dots all over a sunlit street
	if (Group.Reach > 0.0f && Group.Kind != EKind::Kit) Component->SetCullDistance(Group.Reach);
	if (Group.Kind == EKind::Tree) Sway(*Component, 4000);
	if (Group.Kind == EKind::House || Group.Kind == EKind::Tree || Group.Kind == EKind::Car)
	{
		Component->ComponentTags.Add(UZoomiesBreakableComponent::Tag);
		Component->ComponentTags.Add(Group.Kind == EKind::House ? TEXT("ZoomiesBreakable=40") : Group.Kind == EKind::Tree ? TEXT("ZoomiesBreakable=60") : TEXT("ZoomiesBreakable=150"));
	}
	if (Group.Kind == EKind::Water)
	{
		Component->ComponentTags.Add(TEXT("ZoomiesWater"));
		Component->ComponentTags.Add(TEXT("Water"));
	}
	if (!Group.bSolid) Component->SetCollisionEnabled(ECollisionEnabled::NoCollision);
	else if (Group.Kind != EKind::Ground && Group.Kind != EKind::Water)
	{
		Solids.Add(Component);
		if (!bClose) Component->SetCollisionEnabled(ECollisionEnabled::NoCollision);
	}
	if (UInstancedStaticMeshComponent* const Many = Cast<UInstancedStaticMeshComponent>(Component))
	{
		if (Group.Kind == EKind::Kit) Many->SetCullDistances(Group.Reach, Group.Reach); // each by itself, as they stand all over the piece
		Many->SetNumCustomDataFloats(Group.Numbers);
		TArray<FTransform> Places;
		Places.Reserve(Group.Copies.Num());
		for (const FTransform3f& Copy : Group.Copies) Places.Add(FTransform(Copy));
		Many->AddInstances(Places, false);
		for (int32 I = 0; I < Places.Num() && Group.Numbers; I++) Many->SetCustomData(I, MakeArrayView(&Group.Data[I * Group.Numbers], Group.Numbers));
		Copies[Index] = Many;
	}
	else
	{
		Component->SetRelativeTransform(FTransform(Group.Copies[0]));
		for (int32 I = 0; I < Group.Numbers; I++) Component->SetCustomPrimitiveDataFloat(I, Group.Data[I]);
	}
	Component->RegisterComponent();
	if (const int32* const House = HouseByModel.Find(Group.Model))
	{
		HouseParts[*House] = Component;
		HouseOf.Add(Component, *House);
	}
}

void AShowcaseArea::Grow()
{
	if (!Lawn) return;
	const APlayerController* const Player = GetWorld()->GetFirstPlayerController();
	if (!Player || !Player->PlayerCameraManager) return;
	const FVector Eye = GetActorTransform().InverseTransformPosition(Player->PlayerCameraManager->GetCameraLocation());
	const double Half = Lawn->Side * Lawn->Cell * 0.5, Size = PatchCells * Lawn->Cell;
	const FIntPoint Now(FMath::FloorToInt((Eye.X + Half) / Size), FMath::FloorToInt((Eye.Y + Half) / Size));
	const int32 Across = Lawn->Side / PatchCells;
	// Blades are too small to see from higher up.
	const bool bNear = Eye.Z < 12000.0 && Now.X > -PatchReach && Now.Y > -PatchReach && Now.X < Across + PatchReach && Now.Y < Across + PatchReach;
	if (!bNear) return;
	if (Now != Centre)
	{
		Centre = Now;
		for (FPatch& Patch : Patches)
		{
			if (Patch.At.X == MAX_int32 || (FMath::Abs(Patch.At.X - Now.X) <= PatchReach && FMath::Abs(Patch.At.Y - Now.Y) <= PatchReach)) continue;
			Sown.Remove(Patch.At);
			Patch.At = FIntPoint(MAX_int32, MAX_int32);
		}
	}
	// The ground has closed: grass comes back from the edge.
	for (int32 I = Craters.Num() - 1; I >= 0; I--)
	{
		FCrater& One = Craters[I];
		const int32 Step = FMath::Min(RegrowSteps, int32((GetWorld()->GetTimeSeconds() - One.Since - RegrowAfter) / RegrowEvery));
		if (Step <= One.Step) continue;
		One.Step = Step;
		SowAgain(One, false);
		if (Step == RegrowSteps) Craters.RemoveAtSwap(I);
	}
	if (!Again.IsEmpty())
	{
		const FIntPoint Next = Again[0];
		Again.RemoveAt(0);
		if (const int32* const Patch = Sown.Find(Next)) Sow(Patches[*Patch], Next);
	}
	// The nearest bare patches first, a few in each frame.
	FZoomiesWork Work(TEXT("test area: grass"));
	int32 Left = SowPerFrame;
	for (int32 Ring = 0; Ring <= PatchReach && Left > 0; Ring++)
	{
		for (int32 Y = -Ring; Y <= Ring && Left > 0; Y++) for (int32 X = -Ring; X <= Ring && Left > 0; X++)
		{
			if (FMath::Max(FMath::Abs(X), FMath::Abs(Y)) != Ring) continue;
			const FIntPoint At = Now + FIntPoint(X, Y);
			if (At.X < 0 || At.Y < 0 || At.X >= Across || At.Y >= Across || Sown.Contains(At)) continue;
			int32 Free = Patches.IndexOfByPredicate([](const FPatch& One) { return One.At.X == MAX_int32; });
			if (Free == INDEX_NONE) Free = Patches.AddDefaulted();
			Sow(Patches[Free], At);
			Sown.Add(At, Free);
			Left--;
		}
	}
}

void AShowcaseArea::Flatten(const FVector& Where, float Radius)
{
	if (!Lawn) return;
	const FVector At = GetActorTransform().InverseTransformPosition(Where);
	const double Half = Lawn->Side * Lawn->Cell * 0.5, Size = PatchCells * Lawn->Cell;
	if (FMath::Abs(At.X) > Half || FMath::Abs(At.Y) > Half) return;
	SowAgain(Craters.Add_GetRef({ FVector2D(At), Radius, GetWorld()->GetTimeSeconds() }), true);
}

// How high the grass stands beside a crater: none in it, trodden around it, and no edge like a circle's.
float AShowcaseArea::GrassLeft(const FVector2D& Spot, uint32 Luck) const
{
	float Left = 1.0f;
	for (const FCrater& One : Craters)
	{
		const float Radius = One.Radius * (1.0f - One.Step / float(RegrowSteps)) * (0.70f + 0.55f * ((Luck >> 12) & 255) / 255.0f);
		if (Radius > 1.0f) Left = FMath::Min(Left, FMath::GetMappedRangeValueClamped(FVector2f(0.8f, 1.5f), FVector2f(0.0f, 1.0f), float(FVector2D::Distance(Spot, One.At)) / Radius));
	}
	return Left;
}

void AShowcaseArea::SowAgain(const FCrater& Crater, bool bNow)
{
	const double Half = Lawn->Side * Lawn->Cell * 0.5, Size = PatchCells * Lawn->Cell, Reach = Crater.Radius * 1.9;
	const auto On = [&](double V) { return FMath::FloorToInt((V + Half) / Size); };
	for (int32 Y = On(Crater.At.Y - Reach); Y <= On(Crater.At.Y + Reach); Y++) for (int32 X = On(Crater.At.X - Reach); X <= On(Crater.At.X + Reach); X++)
	{
		if (const int32* const Patch = Sown.Find(FIntPoint(X, Y)); Patch && bNow) Sow(Patches[*Patch], FIntPoint(X, Y));
		else if (Patch) Again.AddUnique(FIntPoint(X, Y));
	}
}

// A landing there throws up turf and soil. On a roof or a deck it doesn't.
void AShowcaseArea::TellGrass(const FVector& Where, bool& bGrass)
{
	if (!Lawn) return;
	const FVector At = GetActorTransform().InverseTransformPosition(Where);
	const int32 Side = Lawn->Side, I = FMath::FloorToInt32(At.X / Lawn->Cell + Side * 0.5), J = FMath::FloorToInt32(At.Y / Lawn->Cell + Side * 0.5);
	if (I < 0 || J < 0 || I >= Side || J >= Side) return;
	const int32 Cell = J * Side + I;
	if (Lawn->Growth[Cell] != 0 && FMath::Abs(At.Z - Lawn->Heights[Cell]) < 150.0) bGrass = true;
}

void AShowcaseArea::Sow(FPatch& Patch, FIntPoint At)
{
	Patch.At = At;
	TArray<FTransform> Places[3];
	TArray<float> Data[3];
	const int32 Side = Lawn->Side;
	const float Half = Side * Lawn->Cell * 0.5f;
	// Right and Down: where in its cell, from 0 to 1.
	const auto Put = [&](int32 Set, FIntPoint In, float Right, float Down, float Yaw, float Height)
	{
		const int32 Cell = In.Y * Side + In.X;
		const float Z = Lawn->Heights[Cell];
		// Lean with the ground.
		const float East = FMath::Clamp(In.X + 1 < Side ? Lawn->Heights[Cell + 1] - Z : 0.0f, -30.0f, 30.0f), South = FMath::Clamp(In.Y + 1 < Side ? Lawn->Heights[Cell + Side] - Z : 0.0f, -30.0f, 30.0f);
		const FQuat Turn = FQuat::FindBetweenNormals(FVector::UpVector, FVector(-East, -South, Lawn->Cell).GetSafeNormal()) * FQuat(FVector::UpVector, Yaw);
		// The heights are good to 1.6 cm, and blades that start below the ground leave a bald spot.
		const FVector Spot((In.X + Right) * Lawn->Cell - Half, (In.Y + Down) * Lawn->Cell - Half, Z + East * (Right - 0.5f) + South * (Down - 0.5f) + 1.8f);
		// No yard is a carpet: the grass stands higher where it is moist, paler where it is dry, and clover makes low, dark spots.
		const FVector2D Yard = FVector2D(Spot) * 0.01;
		const float Moist = FMath::PerlinNoise2D(Yard * 0.37), Spotty = FMath::PerlinNoise2D(Yard * 1.1 + 31.7), Single = FMath::Frac(FMath::Abs(Spot.X * 0.713 + Spot.Y * 0.317)) - 0.5f;
		const float Clover = Set == 1 ? 0.0f : FMath::SmoothStep(0.22f, 0.42f, float(FMath::PerlinNoise2D(Yard * 0.83 + 77.3)));
		const float Dry = FMath::SmoothStep(0.05f, 0.55f, -Moist + 0.35f * Spotty) * (1.0f - Clover);
		FLinearColor Tint = FLinearColor(Lawn->Tints[Cell].R, Lawn->Tints[Cell].G, Lawn->Tints[Cell].B) * ((1.0f + 0.10f * Spotty + 0.07f * Single) / 128.0f);
		Tint *= FMath::Lerp(FLinearColor::White, FLinearColor(1.38f, 1.13f, 1.05f), Dry) * FMath::Lerp(FLinearColor::White, FLinearColor(0.66f, 0.86f, 0.72f), Clover);
		// A lawn is mown, so its height hardly changes: where blades got much shorter, the ground showed.
		const float Uneven = Set == 1 ? 0.38f * Moist + 0.25f * Spotty : 0.16f * Moist + 0.10f * Spotty;
		Places[Set].Emplace(Turn, Spot, FVector(1.15, 1.15, Height * (1.0f + Uneven) * (1.0f - 0.25f * Clover)));
		// The last one: how far downwind it stands, in metres, so that gusts run over the lawn.
		Data[Set].Append({ Tint.R, Tint.G, Tint.B, float(Spot.X * 0.0086 + Spot.Y * 0.0051) });
	};
	for (int32 Y = 0; Y < PatchCells; Y++) for (int32 X = 0; X < PatchCells; X++)
	{
		const int32 I = At.X * PatchCells + X, J = At.Y * PatchCells + Y, Cell = J * Side + I;
		const uint8 Kind = Lawn->Growth[Cell] & 15, Quarters = Lawn->Growth[Cell] >> 4; // no quarter named: blades all over
		// 1 lawn, 2 long grass, 3 the leaves below trees with a tuft here and there. Long grass has gaps, a lawn hasn't.
		if (Kind < 1 || Kind > 3) continue;
		const uint32 Luck = HashCombineFast(::GetTypeHash(I), ::GetTypeHash(J)), Chance = MurmurFinalize32(Luck) % 100;
		if (Kind == 3 ? Chance > 22 : Kind == 2 && Chance > 91) continue;
		const FVector2D Spot((I + 0.5) * Lawn->Cell - Half, (J + 0.5) * Lawn->Cell - Half);
		const float Left = Craters.IsEmpty() ? 1.0f : GrassLeft(Spot, MurmurFinalize32(Luck));
		if (Left < 0.12f) continue;
		const int32 Set = Kind != 1 ? 1 : Quarters ? 2 : 0;
		const float Height = (Kind == 1 ? 0.8f : Kind == 2 ? 0.65f : 0.35f) + (Kind == 2 ? 0.7f : 0.4f) * ((Luck >> 8) & 255) / 255.0f;
		// Long grass turns any way and strays from its place, or one sees the rows. A lawn closes only if its squares lie edge to edge: quarter turns, and hardly beside their place.
		const float Aside = ((Luck >> 16) & 255) / 255.0f - 0.5f, Along = (Luck >> 24) / 255.0f - 0.5f;
		const float Stray = Set == 1 ? 0.95f : 0.08f;
		if (Set != 2) Put(Set, FIntPoint(I, J), 0.5f + Aside * Stray, 0.5f + Along * Stray, Set == 1 ? (Luck & 255) / 256.0f * UE_TWO_PI : (Luck & 3) * UE_HALF_PI, Height * Left);
		// Beside a slab or a wall only the quarters that lie on the lawn, each in its place and square to the grid.
		else for (int32 Q = 0; Q < 4; Q++) if (Quarters & 1 << Q) Put(Set, FIntPoint(I, J), Q & 1 ? 0.75f : 0.25f, Q & 2 ? 0.75f : 0.25f, ((Luck >> Q * 2) & 3) * UE_HALF_PI, Height * Left);
	}
	// Right along the slab, the kerb or the bed a row of its own, turned as the edge runs.
	for (const FShowcaseLawn::FEdge& Edge : Lawn->EdgesIn(At))
	{
		const float Right = (Edge.At.X + Half) / Lawn->Cell, Down = (Edge.At.Y + Half) / Lawn->Cell;
		const int32 I = FMath::Clamp(FMath::FloorToInt32(Right), 0, Side - 1), J = FMath::Clamp(FMath::FloorToInt32(Down), 0, Side - 1);
		const uint32 Luck = MurmurFinalize32(HashCombineFast(::GetTypeHash(Edge.At.X), ::GetTypeHash(Edge.At.Y)));
		const float Left = Craters.IsEmpty() ? 1.0f : GrassLeft(FVector2D(Edge.At), Luck);
		if (Left >= 0.12f) Put(2, FIntPoint(I, J), Right - I, Down - J, Edge.Turn + (Luck & 3) * UE_HALF_PI, (0.8f + 0.4f * ((Luck >> 8) & 255) / 255.0f) * Left);
	}
	static const TCHAR* const Names[3] = { TEXT("Lawn"), TEXT("Rough"), TEXT("LawnEdge") };
	for (int32 Set = 0; Set < 3; Set++)
	{
		UInstancedStaticMeshComponent* Blades = Patch.Blades[Set].Get();
		if (Places[Set].IsEmpty())
		{
			if (Blades) Blades->ClearInstances();
			continue;
		}
		if (!Blades)
		{
			UStaticMesh* const Mesh = Cast<UStaticMesh>(FSoftObjectPath(PathOf(Names[Set], false)).ResolveObject());
			if (!Mesh)
			{
				UE_LOG(LogShowcase, Warning, TEXT("Missing: %s"), *PathOf(Names[Set], false));
				continue;
			}
			if (!Kept.Contains(Mesh)) UE_LOG(LogShowcase, Display, TEXT("%s: sowing %s, %d patches at first, %d triangles."), *Piece, Names[Set], Places[Set].Num(), Mesh->GetNumNaniteTriangles());
			Kept.AddUnique(Mesh);
			Blades = NewObject<UInstancedStaticMeshComponent>(this);
			Blades->SetMobility(EComponentMobility::Movable);
			Blades->SetStaticMesh(Mesh);
			Blades->SetupAttachment(RootComponent);
			Blades->SetCollisionEnabled(ECollisionEnabled::NoCollision);
			Blades->SetCanEverAffectNavigation(false);
			Blades->bAffectDistanceFieldLighting = false;
			Blades->bAffectDynamicIndirectLighting = false;
			Blades->SetNumCustomDataFloats(4);
			Sway(*Blades, 2500);
			Blades->SetCullDistance((PatchReach + 0.5f) * PatchCells * Lawn->Cell);
			Blades->RegisterComponent();
			Patch.Blades[Set] = Blades;
		}
		Blades->ClearInstances();
		Blades->AddInstances(Places[Set], false);
		for (int32 I = 0; I < Places[Set].Num(); I++) Blades->SetCustomData(I, MakeArrayView(&Data[Set][I * 4], 4));
		Blades->MarkRenderInstancesDirty();
	}
}

void AShowcaseArea::Leave()
{
	Forget();
	bLeaving = true;
}

void AShowcaseArea::EndPlay(const EEndPlayReason::Type Reason)
{
	Forget();
	if (Shapes) for (Shapes->bStop = true; !Shapes->bDone;) FPlatformProcess::Sleep(0.001f); // one house at most
	Super::EndPlay(Reason);
}

void AShowcaseArea::Forget()
{
	if (bLeaving) return;
	if (Loading) Loading->CancelHandle();
	TArray<uint64> Keys;
	HouseByKey.GetKeys(Keys);
	if (UZoomiesBreakEvents* const Events = UZoomiesBreakEvents::Get(this); Events)
	{
		Events->OnCrater.RemoveAll(this);
		Events->OnAskGrass.RemoveAll(this);
		if (bReady) Events->TargetsUnloaded(Keys);
	}
}

bool AShowcaseArea::FindTarget(const FHitResult& Hit, FZoomiesTarget& Out)
{
	if (const int32* const House = HouseOf.Find(Hit.GetComponent())) return FindTarget(Layout->Houses[*House].Key, Out);
	for (int32 G = 0; G < Copies.Num(); G++) if (Hit.GetComponent() == Copies[G].Get()) return FindTarget(KeyOf(G, Hit.Item), Out);
	return false;
}

bool AShowcaseArea::FindTarget(uint64 Key, FZoomiesTarget& Out)
{
	using EKind = FShowcaseLayout::EKind;
	Out.Key = Key;
	if (const int32* const House = HouseByKey.Find(Key))
	{
		if (!HouseParts[*House].IsValid()) return false;
		Out.Kind = EZoomiesKind::Building;
		Out.Transform = HouseParts[*House]->GetComponentTransform();
		return true;
	}
	int32 Group, Copy;
	if (!FromKey(Key, Group, Copy)) return false;
	const EKind Kind = Layout->Groups[Group].Kind;
	if (Kind != EKind::Tree && Kind != EKind::Car) return false;
	Out.Kind = Kind == EKind::Tree ? EZoomiesKind::Tree : EZoomiesKind::Car;
	Out.Transform = FTransform(Layout->Groups[Group].Copies[Copy]) * Copies[Group]->GetComponentTransform();
	Out.Mesh = Copies[Group]->GetStaticMesh();
	Out.Materials.Reset();
	for (int32 I = 0; I < Copies[Group]->GetNumMaterials(); I++) Out.Materials.Add(Copies[Group]->GetMaterial(I));
	return true;
}

FZoomiesBuildingPtr AShowcaseArea::GetBuilding(uint64 Key)
{
	if (const FZoomiesBuildingPtr* const Found = Known.Find(Key)) return *Found;
	const int32* const Index = HouseByKey.Find(Key);
	if (!Index || Asked.Contains(Key) || !HouseParts[*Index].IsValid()) return nullptr;
	Asked.Add(Key);
	TMap<FString, TWeakObjectPtr<UMaterialInterface>> Wear;
	const auto Look = [&Wear](const UStaticMeshComponent* Part) { if (Part) for (const FName& Slot : Part->GetMaterialSlotNames()) if (!Wear.Contains(Slot.ToString())) Wear.Add(Slot.ToString(), Part->GetMaterialByName(Slot)); };
	Look(HouseParts[*Index].Get());
	for (const FIntPoint& One : Layout->Houses[*Index].Kit) Look(Copies[One.X].Get());
	Async(EAsyncExecution::ThreadPool, [Self = TWeakObjectPtr<AShowcaseArea>(this), Key, Index = *Index, File = Files / TEXT("Homes.zsm"), Set = FPaths::GetPath(Files) / TEXT("Shared/Kit.zsm"), Wear = MoveTemp(Wear), Layout = Layout]
	{
		FShowcaseFile From(File);
		FShowcaseModel Model;
		TArray<uint8> Packed;
		const TSharedRef<FZoomiesBuilding, ESPMode::ThreadSafe> Building = MakeShared<FZoomiesBuilding, ESPMode::ThreadSafe>();
		const bool bGood = From.Read(Index, Packed) && Model.Load(Packed);
		if (bGood)
		{
			// The laser asks what each triangle is made for, so a slot is a material and a part together.
			TMap<FString, uint16> Slots;
			const auto Skin = [&](const FShowcaseModel& Of)
			{
				TMap<uint32, uint16> Here;
				for (int32 T = 0; T < Of.TriangleSlots.Num(); T++)
				{
					const uint32 Both = uint32(Of.TriangleSlots[T]) << 8 | Of.Parts[T];
					uint16* Slot = Here.Find(Both);
					if (!Slot)
					{
						const FString& Name = Of.Slots[Of.TriangleSlots[T]];
						uint16& Given = Slots.FindOrAdd(FString::Printf(TEXT("%s %d"), *Name, Of.Parts[T]), MAX_uint16);
						if (Given == MAX_uint16)
						{
							FZoomiesSkinSlot& New = Building->Slots.AddDefaulted_GetRef();
							New.Skin = EZoomiesSkin(FMath::Min<uint8>(Of.Parts[T], 4));
							New.Material = Wear.FindRef(Name);
							New.Thickness = New.Skin == EZoomiesSkin::Glass ? 0.6f : New.Skin == EZoomiesSkin::Detail ? 4.0f : 18.0f;
							Given = uint16(Building->Slots.Num() - 1);
						}
						Slot = &Here.Add(Both, Given);
					}
					Building->TriangleSlots.Add(*Slot);
				}
			};
			const FShowcaseLayout::FHouse& House = Layout->Houses[Index];
			Skin(Model);
			Building->Positions = MoveTemp(Model.Positions);
			Building->Normals = MoveTemp(Model.Normals);
			Building->UVs = MoveTemp(Model.UVs);
			Building->Colors = MoveTemp(Model.Colors);
			Building->Indices = MoveTemp(Model.Indices);
			// Its windows and doors, in its colours: out here no copy brings them along any more.
			static const TMap<FString, FShowcaseModel> Kit = [&Set]
			{
				TMap<FString, FShowcaseModel> Read;
				FShowcaseFile All(Set);
				TArray<uint8> Bytes;
				for (int32 I = 0; I < All.Num(); I++) if (FShowcaseModel One; All.Read(I, Bytes) && One.Load(Bytes)) Read.Add(One.Name, MoveTemp(One));
				return Read;
			}();
			const FTransform3f Stands(FRotator3f(0.0f, House.Yaw, 0.0f), House.At);
			for (const FIntPoint& At : House.Kit)
			{
				const FShowcaseLayout::FGroup& Group = Layout->Groups[At.X];
				const FShowcaseModel* const One = Kit.Find(Group.Model);
				if (!One) continue;
				const FTransform3f To = Group.Copies[At.Y].GetRelativeTransform(Stands);
				const float* const Own = &Group.Data[At.Y * Group.Numbers];
				TArray<uint16> Wears;
				Wears.SetNumZeroed(One->Positions.Num());
				for (int32 I = 0; I < One->Indices.Num(); I++) Wears[One->Indices[I]] = One->TriangleSlots[I / 3];
				const uint32 First = Building->Positions.Num();
				Skin(*One);
				for (const uint32 Corner : One->Indices) Building->Indices.Add(First + Corner);
				Building->UVs.Append(One->UVs);
				for (int32 I = 0; I < One->Positions.Num(); I++)
				{
					Building->Positions.Add(To.TransformPosition(One->Positions[I]));
					Building->Normals.Add(To.TransformVectorNoScale(One->Normals[I]));
					FColor C = One->Colors[I];
					const FString& Slot = One->Slots[Wears[I]];
					if (const float* const Paint = Slot == TEXT("trim") ? Own : Slot == TEXT("paint") ? Own + 3 : nullptr)
					{
						C.R = uint8(C.R * FMath::Clamp(Paint[0], 0.0f, 1.0f));
						C.G = uint8(C.G * FMath::Clamp(Paint[1], 0.0f, 1.0f));
						C.B = uint8(C.B * FMath::Clamp(Paint[2], 0.0f, 1.0f));
					}
					else if (Slot == TEXT("glass")) // as GLASS in ZoomiesShowcase_setup.py works it out
					{
						const float Blind = C.G < 32 ? Own[7] : C.G < 96 ? Own[7] * 2.0f : C.G < 160 ? Own[7] * 2.0f - 1.0f : 0.0f;
						C.R = uint8(FMath::Clamp(Own[6], 0.0f, 1.0f) * 255.0f);
						C.G = uint8(FMath::Clamp(Blind, 0.0f, 1.0f) * 255.0f);
					}
					Building->Colors.Add(C);
				}
			}
			if (!House.Outline.IsEmpty()) Building->Footprint.Add(House.Outline);
			Building->BaseHeight = House.Base;
			Building->EaveHeight = House.Eave;
			Building->StoreyHeight = House.Storey;
		}
		AsyncTask(ENamedThreads::GameThread, [Self, Key, Building, bGood]
		{
			if (AShowcaseArea* const Area = Self.Get()) Area->Known.Add(Key, bGood ? FZoomiesBuildingPtr(Building) : nullptr);
		});
	});
	return nullptr;
}

void AShowcaseArea::SetTargetHidden(uint64 Key, bool bHide)
{
	if (const int32* const House = HouseByKey.Find(Key))
	{
		if (UStaticMeshComponent* const Part = HouseParts[*House].Get())
		{
			Part->SetVisibility(!bHide);
			for (const FIntPoint& One : Layout->Houses[*House].Kit) Sink(One.X, One.Y, bHide);
			if (!bHide && Turning.Contains(HouseParts[*House])) return; // gets its turn
			Part->SetCollisionEnabled(bHide || !bClose ? ECollisionEnabled::NoCollision : ECollisionEnabled::QueryAndPhysics);
		}
		return;
	}
	int32 Group, Copy;
	if (!FromKey(Key, Group, Copy)) return;
	Sink(Group, Copy, bHide);
}

void AShowcaseArea::Sink(int32 Group, int32 Copy, bool bDown)
{
	if (!Copies[Group].IsValid()) return;
	FTransform At(Layout->Groups[Group].Copies[Copy]);
	// Out of sight below the ground. Taking it away would give the others new numbers.
	if (bDown) At.AddToTranslation(FVector(0.0, 0.0, -20000.0));
	Copies[Group]->UpdateInstanceTransform(Copy, At, false, true, true);
}
