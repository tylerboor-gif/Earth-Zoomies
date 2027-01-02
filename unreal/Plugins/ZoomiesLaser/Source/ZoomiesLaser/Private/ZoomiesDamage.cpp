#include "ZoomiesDamage.h"

#include "Async/Async.h"
#include "Components/BoxComponent.h"
#include "Components/InstancedStaticMeshComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Engine/StaticMesh.h"
#include "Engine/World.h"
#include "Engine/OverlapResult.h"
#include "GameFramework/Pawn.h"
#include "GameFramework/PlayerController.h"
#include "Camera/PlayerCameraManager.h"
#include "HAL/IConsoleManager.h"
#include "HAL/PlatformTime.h"
#include "Materials/MaterialInstanceDynamic.h"
#include "Materials/MaterialInterface.h"
#include "Misc/CommandLine.h"
#include "Misc/Parse.h"
#include "Modules/ModuleManager.h"
#include "ZoomiesActors.h"
#include "ZoomiesEarth.h"
#include "ZoomiesMesh.h"
#include "ZoomiesWork.h"

IMPLEMENT_MODULE(FDefaultModuleImpl, ZoomiesLaser);

namespace ZoomiesDamageLimits
{
	constexpr int32 MostRubble = 160;     // pieces that exist at once
	constexpr int32 MostWhenSlow = 70;    // the same when the frame rate suffers
	constexpr int32 MostWorkers = 2;      // buildings being cut at once
	constexpr double UploadSeconds = 0.002; // of each frame, for new meshes
	constexpr float FetchSeconds = 5.f;   // then a building that never comes is let go
	constexpr float DrawSeconds = 0.4f;   // the longest a house stays whole while its ruin can not be drawn yet
	constexpr float WarmSeconds = 10.f;  // and while the shaders for that are still being compiled, which happens once on each computer
}

/** What a worker hands back. */
struct FZoomiesCut
{
	struct FBlock
	{
		int32 Index = 0;
		ZoomiesMesh::FMadePtr Made;
		bool bHeap = false;
	};
	struct FPiece
	{
		ZoomiesMesh::FMadePtr Made;
		FTransform Place; // in the building
		FVector Half = FVector::ZeroVector;
		float Mass = 1.f;
		bool bFell = false;
	};
	struct FGlass
	{
		FVector At = FVector::ZeroVector, Normal = FVector::UpVector;
		float Area = 0.f;
	};
	TArray<FBlock> Blocks;
	TArray<FPiece> Pieces;
	TArray<FGlass> Glass;
	bool bCollapsed = false;
};

/** A building that has been hit. */
struct FZoomiesRuinState
{
	uint64 Key = 0;
	TWeakObjectPtr<UObject> Breakable;
	FTransform Transform;
	TWeakObjectPtr<AZoomiesRuin> Actor;
	TSharedPtr<zbreak::Building, ESPMode::ThreadSafe> Building; // only touched by the one job at work
	TArray<zbreak::Hit> Waiting;
	TFuture<TSharedPtr<FZoomiesCut, ESPMode::ThreadSafe>> Job;
	TSharedPtr<FZoomiesCut, ESPMode::ThreadSafe> Cut;
	int32 NextBlock = 0, NextPiece = 0;
	TArray<AZoomiesRubble*> Pieces; // made, waiting for the hole; the subsystem keeps them alive
	FVector LastNormal = FVector::UpVector;
	TArray<FVector4> Hot; // where the beam cut since the last hole, and how wide
	float Waited = 0.f, Warmed = 0.f;
	double HitAt = 0.0;  // of what the next hole answers
	uint64 HitFrame = 0;
	bool bReplay = false, bSet = false, bShown = false;
};

struct FZoomiesFallen
{
	TWeakObjectPtr<AZoomiesRubble> Tree;
	FTransform Upright;
	FVector Axis = FVector::RightVector;
	zbeam::Topple Topple;
};

struct FZoomiesDamageState
{
	zbeam::Book Book;
	TMap<uint64, TSharedPtr<FZoomiesRuinState>> Ruins;
	TMap<uint64, TWeakObjectPtr<UObject>> Hidden; // cars and trees that are gone
	TArray<FZoomiesFallen> Fallen;
	zbreak::Dice Dice{97};
	uint32 Seed = 1;
	float Frame = 1.f / 60.f;
	float SparksDue = 0.f;
};

namespace
{
	IZoomiesBreakable* AsBreakable(const TWeakObjectPtr<UObject>& Object)
	{
		return Cast<IZoomiesBreakable>(Object.Get());
	}

	/** The lawn, the drive, the slope: rubble that rolls away needs something to lie on. */
	zbreak::Land GroundAround(const FZoomiesBuilding& Building, const FTransform& Place)
	{
		zbreak::Land Land;
		if (!GWorld || Building.Footprint.IsEmpty())
		{
			return Land;
		}
		FBox2D Around(ForceInit);
		for (const FVector2f& P : Building.Footprint[0])
		{
			Around += FVector2D(P.X * 0.01, P.Y * -0.01);
		}
		Around = Around.ExpandBy(10.0);
		const FVector2D Size = Around.GetSize();
		Land.step = float(FMath::Max(1.8, Size.GetMax() / 18.0));
		Land.x = float(Around.Min.X);
		Land.y = float(Around.Min.Y);
		Land.nx = int(Size.X / Land.step) + 2;
		Land.ny = int(Size.Y / Land.step) + 2;
		const float Base = Building.BaseHeight * 0.01f;
		FCollisionQueryParams Params(SCENE_QUERY_STAT(ZoomiesFloor), true);
		for (int J = 0; J < Land.ny; J++)
		{
			for (int I = 0; I < Land.nx; I++)
			{
				const zbreak::V3 At{Land.x + float(I) * Land.step, Land.y + float(J) * Land.step, Base};
				const FVector Middle = Place.TransformPosition(ZoomiesMesh::FromCore(At));
				FHitResult Hit;
				const bool bGround = GWorld->LineTraceSingleByChannel(Hit, Middle + FVector(0.0, 0.0, 350.0), Middle - FVector(0.0, 0.0, 500.0), ECC_Visibility, Params) && !Hit.bStartPenetrating
					&& Hit.ImpactNormal.Z > 0.6 && Hit.GetComponent() && !Hit.GetComponent()->ComponentHasTag(UZoomiesBreakableComponent::Tag);
				Land.z.push_back(bGround ? ZoomiesMesh::ToCore(Place.InverseTransformPosition(Hit.ImpactPoint)).z : Base);
			}
		}
		return Land;
	}

	TSharedPtr<FZoomiesCut, ESPMode::ThreadSafe> CutOnWorker(FZoomiesBuildingPtr Source, TSharedPtr<zbreak::Building, ESPMode::ThreadSafe> Building, const TArray<zbreak::Hit>& Hits, const zbreak::Land& Land, bool bReplay)
	{
		TSharedPtr<FZoomiesCut, ESPMode::ThreadSafe> Out = MakeShared<FZoomiesCut, ESPMode::ThreadSafe>();
		if (Source)
		{
			zbreak::Shape Shape = ZoomiesMesh::ToShape(*Source);
			Shape.land = Land;
			*Building = zbreak::Building(Shape);
		}
		for (const zbreak::Hit& Hit : Hits)
		{
			const zbreak::Result Result = Building->strike(Hit);
			Out->bCollapsed |= Result.collapsed;
			if (bReplay)
			{
				continue;
			}
			for (const zbreak::Chunk& Chunk : Result.chunks)
			{
				FZoomiesCut::FPiece& Piece = Out->Pieces.AddDefaulted_GetRef();
				Piece.Made = ZoomiesMesh::Prepare(Chunk.mesh, false);
				// Mirroring north to south also mirrors the piece's own second axis.
				Piece.Place = FTransform(FMatrix(ZoomiesMesh::FromCoreDirection(Chunk.axis[0]), -ZoomiesMesh::FromCoreDirection(Chunk.axis[1]),
					ZoomiesMesh::FromCoreDirection(Chunk.axis[2]), ZoomiesMesh::FromCore(Chunk.centre)));
				Piece.Half = FVector(Chunk.half.x, Chunk.half.y, Chunk.half.z) * 100.0;
				Piece.Mass = Chunk.mass;
				Piece.bFell = Chunk.fell;
			}
			for (const zbreak::Shard& Shard : Result.shards)
			{
				Out->Glass.Add({ZoomiesMesh::FromCore(Shard.at), ZoomiesMesh::FromCoreDirection(Shard.normal), Shard.area});
			}
		}
		for (size_t I = 0; I < Building->blocks().size(); I++)
		{
			zbreak::Block& Block = Building->blocks()[I];
			if (Block.dirty)
			{
				Block.dirty = false;
				Out->Blocks.Add({int32(I), ZoomiesMesh::Prepare(Block.soup, true, Building->debrisSection()), Block.heap && !Block.spilt && !Block.soup.empty()});
			}
		}
		return Out;
	}
}

/** Vents and pipes stand on a roof as things of their own. Where it is gone, so are they. */
static void TakeRoofThings(const UObject* City, const AZoomiesRuin& Ruin)
{
	const AActor* Town = Cast<AActor>(City);
	if (!Town)
	{
		return;
	}
	const FBox Around = Ruin.GetComponentsBoundingBox(true).ExpandBy(FVector(50.0, 50.0, 2500.0));
	TInlineComponentArray<UInstancedStaticMeshComponent*> Things(Town);
	for (UInstancedStaticMeshComponent* Many : Things)
	{
		if (!Many->GetStaticMesh() || !Many->GetStaticMesh()->GetName().StartsWith(TEXT("Roof")))
		{
			continue;
		}
		for (int32 I = 0; I < Many->GetInstanceCount(); I++)
		{
			FTransform At;
			if (!Many->GetInstanceTransform(I, At, true) || !Around.IsInsideXY(At.GetLocation()) || At.GetLocation().Z < Around.Min.Z)
			{
				continue;
			}
			FHitResult Roof;
			const FVector Foot = At.GetLocation();
			if (!Ruin.ActorLineTraceSingle(Roof, Foot + FVector(0.0, 0.0, 60.0), Foot - FVector(0.0, 0.0, 60.0), ECC_Visibility, FCollisionQueryParams()))
			{
				// Out of sight below the ground. Taking it away would give the others new numbers.
				At.AddToTranslation(FVector(0.0, 0.0, -20000.0));
				Many->UpdateInstanceTransform(I, At, true, true, true);
			}
		}
	}
}

// ---------------------------------------------------------------- life

UZoomiesDamage* UZoomiesDamage::Get(const UObject* WorldContext)
{
	const UWorld* World = WorldContext ? WorldContext->GetWorld() : nullptr;
	return World ? World->GetSubsystem<UZoomiesDamage>() : nullptr;
}

bool UZoomiesDamage::DoesSupportWorldType(const EWorldType::Type WorldType) const
{
	return (WorldType == EWorldType::Game || WorldType == EWorldType::PIE) && !FParse::Param(FCommandLine::Get(), TEXT("NoLaser"));
}

TStatId UZoomiesDamage::GetStatId() const
{
	RETURN_QUICK_DECLARE_CYCLE_STAT(UZoomiesDamage, STATGROUP_Tickables);
}

void UZoomiesDamage::OnWorldBeginPlay(UWorld& InWorld)
{
	Super::OnWorldBeginPlay(InWorld);
	State = MakePimpl<FZoomiesDamageState>();
	Effects(); // now, not at the first hit
	if (UZoomiesBreakEvents* Events = UZoomiesBreakEvents::Get(this))
	{
		LoadedHandle = Events->OnLoaded.AddUObject(this, &UZoomiesDamage::HandleLoaded);
		UnloadedHandle = Events->OnUnloaded.AddUObject(this, &UZoomiesDamage::HandleUnloaded);
		StruckHandle = Events->OnStruck.AddUObject(this, &UZoomiesDamage::HandleStruck);
		Events->DamagedQuery.BindUObject(this, &UZoomiesDamage::IsDamaged);
	}
	if (UZoomiesEarth* Earth = UZoomiesEarth::Get(this))
	{
		OriginHandle = Earth->OnOriginMoved.AddUObject(this, &UZoomiesDamage::HandleOrigin);
	}
}

void UZoomiesDamage::Deinitialize()
{
	if (State)
	{
		// A worker may still be reading; it holds its own references, so letting go is safe.
		State->Ruins.Empty();
	}
	if (UZoomiesBreakEvents* Events = UZoomiesBreakEvents::Get(this))
	{
		Events->OnLoaded.Remove(LoadedHandle);
		Events->OnUnloaded.Remove(UnloadedHandle);
		Events->OnStruck.Remove(StruckHandle);
		Events->DamagedQuery.Unbind();
	}
	if (UZoomiesEarth* Earth = UZoomiesEarth::Get(this))
	{
		Earth->OnOriginMoved.Remove(OriginHandle);
	}
	Super::Deinitialize();
}

AZoomiesEffects* UZoomiesDamage::Effects()
{
	if (!EffectsActor)
	{
		EffectsActor = GetWorld()->SpawnActor<AZoomiesEffects>();
	}
	return EffectsActor;
}

bool UZoomiesDamage::IsDamaged(uint64 Key) const
{
	return State && State->Book.find(Key) != nullptr;
}

AZoomiesRubble* UZoomiesDamage::TakeRubble()
{
	using EPhase = AZoomiesRubble::EPhase;
	const int32 Most = State->Frame > 1.f / 40.f ? ZoomiesDamageLimits::MostWhenSlow : ZoomiesDamageLimits::MostRubble;
	AZoomiesRubble* Oldest = nullptr;
	int32 Used = 0;
	AZoomiesRubble* Spare = nullptr;
	for (AZoomiesRubble* Piece : Rubble)
	{
		if (Piece->Phase == EPhase::Free)
		{
			Spare = Piece;
			continue;
		}
		Used++;
		// What lies still goes first, then what has been loose the longest. Never one that waits for its hole.
		const auto Rank = [](const AZoomiesRubble* P) { return P->Age + (P->Phase == EPhase::Loose ? 0.f : 1000.f); };
		if (Piece->Phase != EPhase::Ready && (!Oldest || Rank(Piece) > Rank(Oldest)))
		{
			Oldest = Piece;
		}
	}
	if (Used >= Most)
	{
		if (!Oldest)
		{
			return nullptr;
		}
		Oldest->Free();
		return Oldest;
	}
	if (!Spare)
	{
		Spare = GetWorld()->SpawnActor<AZoomiesRubble>();
		if (Spare)
		{
			Spare->SetActorHiddenInGame(true);
			Rubble.Add(Spare);
		}
	}
	return Spare;
}

// ---------------------------------------------------------------- what was hit

FZoomiesFound UZoomiesDamage::Identify(const FHitResult& Hit, const FVector& Direction) const
{
	static const FName WaterTag(TEXT("ZoomiesWater"));
	FZoomiesFound Found;
	Found.Hit = Hit;
	Found.Direction = Direction;
	AActor* Actor = Hit.GetActor();
	UPrimitiveComponent* Component = Hit.GetComponent();
	if (const AZoomiesRuin* Ruin = Cast<AZoomiesRuin>(Actor))
	{
		const TSharedPtr<FZoomiesRuinState>* Known = State ? State->Ruins.Find(Ruin->Key) : nullptr;
		Found.Target.Key = Ruin->Key;
		Found.Target.Kind = EZoomiesKind::Building;
		Found.Target.Transform = Ruin->GetActorTransform();
		Found.Breakable = Known ? (*Known)->Breakable : nullptr;
		return Found;
	}
	for (UObject* Candidate : {static_cast<UObject*>(Component), static_cast<UObject*>(Actor)})
	{
		if (IZoomiesBreakable* Breakable = Cast<IZoomiesBreakable>(Candidate))
		{
			if (Breakable->FindTarget(Hit, Found.Target))
			{
				Found.Breakable = Candidate;
				return Found;
			}
		}
	}
	// Ground gets one name, loose things their own.
	Found.Target.Key = 1;
	Found.Target.Kind = EZoomiesKind::Ground;
	if ((Component && Component->ComponentHasTag(WaterTag)) || (Actor && Actor->ActorHasTag(WaterTag)))
	{
		Found.Target.Kind = EZoomiesKind::Water;
	}
	else if (Component && Component->IsSimulatingPhysics())
	{
		Found.Target.Kind = EZoomiesKind::Prop;
		Found.Target.Key = uint64(Component->GetUniqueID()) + 2;
	}
	return Found;
}

// For test pictures: as if the beam swept over what the camera sees.
static FAutoConsoleCommandWithWorldAndArgs StrikeCommand(TEXT("zoomies.Strike"), TEXT("Hits what is before the camera. How many times, over how many degrees, how wide each (cm), degrees up."),
	FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const TArray<FString>& Words, UWorld* World)
{
	UZoomiesDamage* Damage = UZoomiesDamage::Get(World);
	const APlayerController* Player = World ? World->GetFirstPlayerController() : nullptr;
	if (!Damage || !Player || !Player->PlayerCameraManager)
	{
		return;
	}
	const auto Number = [&Words](int32 Index, float Else) { return Words.IsValidIndex(Index) ? FCString::Atof(*Words[Index]) : Else; };
	const int32 Count = FMath::Clamp(int32(Number(0, 1.f)), 1, 60);
	const FVector Eye = Player->PlayerCameraManager->GetCameraLocation();
	const FQuat Look = Player->PlayerCameraManager->GetCameraRotation().Quaternion();
	for (int32 I = 0; I < Count; I++)
	{
		const float Aside = Count > 1 ? (float(I) / float(Count - 1) - 0.5f) * Number(1, 0.f) : 0.f;
		const FVector Way = (Look * FRotator(Number(3, 0.f), Aside, 0.f).Quaternion()).GetForwardVector();
		FHitResult Hit;
		if (!World->LineTraceSingleByChannel(Hit, Eye, Eye + Way * 40000.0, ECC_Visibility, FCollisionQueryParams(SCENE_QUERY_STAT(ZoomiesStrike), true, Player->GetPawn())))
		{
			continue;
		}
		const FZoomiesFound Found = Damage->Identify(Hit, Way);
		switch (Found.Target.Kind)
		{
		case EZoomiesKind::Building: Damage->Break(Found, Number(2, 180.f), true); break;
		case EZoomiesKind::Car: Damage->Explode(Found); break;
		case EZoomiesKind::Tree: Damage->Ignite(Found); Damage->Topple(Found); break;
		default: Damage->Crater(Found); break;
		}
		UE_LOG(LogTemp, Display, TEXT("Strike: %s, kind %d, %.0f m away"), *GetNameSafe(Hit.GetComponent()), int32(Found.Target.Kind), Hit.Distance * 0.01);
	}
}));

void UZoomiesDamage::Break(const FZoomiesFound& Found, float Radius, bool bHot)
{
	if (!State || Found.Target.Kind != EZoomiesKind::Building || Found.Target.Key == 0)
	{
		return;
	}
	const FTransform& Place = Found.Target.Transform;
	zbreak::Hit Hit;
	Hit.at = ZoomiesMesh::ToCore(Place.InverseTransformPosition(Found.Hit.ImpactPoint));
	Hit.normal = ZoomiesMesh::ToCoreDirection(Place.InverseTransformVectorNoScale(Found.Hit.ImpactNormal));
	Hit.radius = Radius * 0.01f;
	Hit.seed = State->Seed++;

	TSharedPtr<FZoomiesRuinState>& Ruin = State->Ruins.FindOrAdd(Found.Target.Key);
	if (!Ruin)
	{
		if (!Found.Breakable.IsValid())
		{
			State->Ruins.Remove(Found.Target.Key);
			return;
		}
		Ruin = MakeShared<FZoomiesRuinState>();
		Ruin->Key = Found.Target.Key;
		Ruin->Breakable = Found.Breakable;
		Ruin->Transform = Place;
		// Damage from before it unloaded, if it is hit again before that is back.
		if (const zbeam::Book::Entry* Old = State->Book.find(Ruin->Key))
		{
			for (const zbreak::Hit& Before : Old->hits)
			{
				Ruin->Waiting.Add(Before);
			}
		}
	}
	if (Ruin->HitAt == 0.0)
	{
		Ruin->HitAt = FPlatformTime::Seconds();
		Ruin->HitFrame = GFrameCounter;
	}
	Ruin->Waiting.Add(Hit);
	if (bHot)
	{
		// The hole takes some frames to cut. The hit itself must not wait for it.
		AZoomiesEffects* Show = Effects();
		Show->Flash(Found.Hit.ImpactPoint, 1.5f);
		Show->Throw(zbeam::Bit::Spark, 14, Found.Hit.ImpactPoint, Found.Hit.ImpactNormal, 11.f);
		Show->Throw(zbeam::Bit::Dust, 2, Found.Hit.ImpactPoint, Found.Hit.ImpactNormal, 3.5f, 0.4f + Radius * 0.002f);
		Ruin->Hot.Add(FVector4(Place.InverseTransformPosition(Found.Hit.ImpactPoint), Radius));
	}
	Ruin->LastNormal = Found.Hit.ImpactNormal;
	std::vector<zbreak::Hit>& Hits = State->Book.open(Ruin->Key, zbeam::Kind::Building).hits;
	// A building gives way long before this; a limit all the same.
	if (Hits.size() < 256)
	{
		Hits.push_back(Hit);
	}
}

void UZoomiesDamage::TickRuins()
{
	const double Until = FPlatformTime::Seconds() + ZoomiesDamageLimits::UploadSeconds;
	int32 Working = 0;
	for (const auto& Pair : State->Ruins)
	{
		Working += Pair.Value->Job.IsValid() ? 1 : 0;
	}
	for (auto It = State->Ruins.CreateIterator(); It; ++It)
	{
		FZoomiesRuinState& Ruin = *It->Value;
		IZoomiesBreakable* Breakable = AsBreakable(Ruin.Breakable);
		if (AZoomiesRuin* Known = Ruin.Actor.Get())
		{
			Known->Cool(State->Frame);
		}

		if (Ruin.Job.IsValid() && Ruin.Job.IsReady())
		{
			Ruin.Cut = Ruin.Job.Get();
			Ruin.Job.Reset();
			Ruin.NextBlock = Ruin.NextPiece = 0;
		}

		if (!Ruin.Cut && !Ruin.Job.IsValid() && Ruin.Waiting.Num() > 0 && Working < ZoomiesDamageLimits::MostWorkers)
		{
			FZoomiesBuildingPtr Source;
			if (!Ruin.Building)
			{
				Source = Breakable ? Breakable->GetBuilding(Ruin.Key) : nullptr;
				if (!Source)
				{
					Ruin.Waited += State->Frame;
					if (!Breakable || Ruin.Waited > ZoomiesDamageLimits::FetchSeconds)
					{
						It.RemoveCurrent();
					}
					continue;
				}
				FActorSpawnParameters Params;
				Params.SpawnCollisionHandlingOverride = ESpawnActorCollisionHandlingMethod::AlwaysSpawn;
				AZoomiesRuin* Actor = GetWorld()->SpawnActor<AZoomiesRuin>(AZoomiesRuin::StaticClass(), Ruin.Transform, Params);
				if (!Actor)
				{
					continue;
				}
				Actor->Key = Ruin.Key;
				for (const FZoomiesSkinSlot& Slot : Source->Slots)
				{
					Actor->Materials.Add(Slot.Material.Get());
				}
				// All that zbreak::Building adds itself has one material, which knows wood from plaster by the vertex colour.
				if (UMaterialInterface* Wreck = AZoomiesEffects::Material(TEXT("M_LaserRim")))
				{
					Actor->Rim = UMaterialInstanceDynamic::Create(Wreck, Actor);
				}
				for (int32 I = 0; I < zbreak::Building::Own; I++)
				{
					Actor->Materials.Add(Actor->Rim);
				}
				Effects()->WarmAround(Ruin.Transform.GetLocation(), 4000.f); // the laser reaches further than he has been
				Ruin.Actor = Actor;
				Ruin.Building = MakeShared<zbreak::Building, ESPMode::ThreadSafe>(zbreak::Shape());
			}
			TArray<zbreak::Hit> Hits = MoveTemp(Ruin.Waiting);
			Ruin.Waiting.Reset();
			Ruin.Job = Async(EAsyncExecution::ThreadPool, [Source, Building = Ruin.Building, Hits = MoveTemp(Hits), Land = Source ? GroundAround(*Source, Ruin.Transform) : zbreak::Land(), bReplay = Ruin.bReplay]()
			{
				return CutOnWorker(Source, Building, Hits, Land, bReplay);
			});
			Working++;
		}

		AZoomiesRuin* Actor = Ruin.Actor.Get();
		if (!Ruin.Cut || !Actor)
		{
			continue;
		}
		TArray<UMaterialInterface*> Materials;
		for (UMaterialInterface* Material : Actor->Materials)
		{
			Materials.Add(Material);
		}
		// A piece has a space of its own, where the glowing spots would be in the wrong place.
		TArray<UMaterialInterface*> Cold = Materials;
		for (int32 I = 1; I <= FMath::Min(zbreak::Building::Own, Cold.Num()); I++)
		{
			Cold[Cold.Num() - I] = AZoomiesEffects::Material(TEXT("M_LaserRim"));
		}
		FZoomiesCut& Cut = *Ruin.Cut;

		// Everything new is made out of sight, a little each frame, then shown at once.
		while (Ruin.NextBlock < Cut.Blocks.Num() && FPlatformTime::Seconds() < Until)
		{
			FZoomiesWork Doing(TEXT("making a ruin"));
			Actor->Next.Add(ZoomiesMesh::Finish(Actor, *Cut.Blocks[Ruin.NextBlock++].Made, Materials));
		}
		if (Ruin.NextBlock < Cut.Blocks.Num())
		{
			continue;
		}
		while (Ruin.NextPiece < Cut.Pieces.Num() && FPlatformTime::Seconds() < Until)
		{
			const FZoomiesCut::FPiece& Piece = Cut.Pieces[Ruin.NextPiece++];
			const FTransform At = Piece.Place * Actor->GetActorTransform();
			// Crumbs become grit, which costs no physics.
			AZoomiesRubble* Slab = Piece.Half.GetMax() > 14.0 ? TakeRubble() : nullptr;
			if (!Slab)
			{
				Effects()->Throw(zbeam::Bit::Grit, 4, At.GetLocation(), Ruin.LastNormal, 5.f);
				continue;
			}
			Slab->Slab->SetStaticMesh(ZoomiesMesh::Finish(Slab, *Piece.Made, Cold));
			Slab->SetBody(Piece.Half, Piece.Mass);
			Slab->SetActorTransform(At, false, nullptr, ETeleportType::TeleportPhysics);
			// Kept with its reason for flying until the hole opens.
			Slab->Tags.Reset();
			if (Piece.bFell)
			{
				Slab->Tags.Add(TEXT("Fell"));
			}
			Ruin.Pieces.Add(Slab);
		}
		if (Ruin.NextPiece < Cut.Pieces.Num())
		{
			continue;
		}

		FZoomiesWork Doing(TEXT("opening a ruin"));
		if (!Ruin.bSet)
		{
			for (int32 I = 0; I < Cut.Blocks.Num(); I++)
			{
				Actor->Block(Cut.Blocks[I].Index)->SetStaticMesh(Actor->Next[I]);
			}
			Actor->Next.Reset();
			Ruin.bSet = true;
			Ruin.Waited = Ruin.Warmed = 0.f;
		}
		// Unreal leaves out what it has no shaders for yet. The whole house stays until its ruin can take its place.
		// In the test area a broken house needs other shaders than a whole one. They are made when he comes near; whoever is quicker than that waits for them.
		const bool bWarming = Effects()->IsWarming() && Ruin.Warmed < ZoomiesDamageLimits::WarmSeconds;
		if (!Ruin.bShown && (bWarming || (!Actor->CanBeDrawn() && Ruin.Waited < ZoomiesDamageLimits::DrawSeconds)))
		{
			(bWarming ? Ruin.Warmed : Ruin.Waited) += State->Frame;
			continue;
		}
		Ruin.bSet = false;
		if (!Ruin.bShown)
		{
			if (Breakable)
			{
				Breakable->SetTargetHidden(Ruin.Key, true);
			}
			Actor->ShowRuin();
			Ruin.bShown = true;
		}
		// A hole should follow its hit within a quarter of a second; send-this.txt tells whether it does.
		if (const double Late = FPlatformTime::Seconds() - Ruin.HitAt; Ruin.HitAt > 0.0 && Late > 0.25)
		{
			UE_LOG(LogTemp, Display, TEXT("Laser: a hole came %.2f s and %d frames after its hit, %d parts and %d pieces%s."), Late, int32(GFrameCounter - Ruin.HitFrame), Cut.Blocks.Num(), Cut.Pieces.Num(), Cut.bCollapsed ? TEXT(", and all fell") : TEXT(""));
		}
		Ruin.HitAt = 0.0;
		TakeRoofThings(Ruin.Breakable.Get(), *Actor);
		zbreak::Dice& Dice = State->Dice;
		FVector Middle = FVector::ZeroVector;
		for (AZoomiesRubble* Slab : Ruin.Pieces)
		{
			const bool bFell = Slab->ActorHasTag(TEXT("Fell"));
			const FVector Any(Dice.in(-1.f, 1.f), Dice.in(-1.f, 1.f), Dice.in(-1.f, 1.f));
			// What is cut loose drops out of its place. Only small pieces are flung, and a roof doesn't take off.
			const float Light = FMath::GetMappedRangeValueClamped(FVector2f(30.f, 150.f), FVector2f(1.f, 0.25f), float(Slab->Body->GetUnscaledBoxExtent().GetMax()));
			const FVector Out = FVector(Ruin.LastNormal.X, Ruin.LastNormal.Y, 0.0) * Dice.in(200.f, 600.f) + FVector(0.0, 0.0, Dice.in(-50.f, 200.f));
			const FVector Speed = bFell ? Any * 90.0 : (Out + Any * 180.0) * Light;
			Slab->Let(Speed, Any * (bFell ? 25.0 : 40.0 + 120.0 * Light));
			Middle += Slab->GetActorLocation() / Ruin.Pieces.Num();
		}
		if (Ruin.Pieces.Num() > 0 && !Ruin.bReplay)
		{
			AZoomiesEffects* Show = Effects();
			Show->Throw(zbeam::Bit::Grit, 16, Middle, Ruin.LastNormal, 8.f);
			Show->Throw(zbeam::Bit::Dust, 2, Middle, Ruin.LastNormal, 3.f, 0.55f);
			if (Cut.bCollapsed)
			{
				Collapsed(Ruin, Middle);
			}
			Show->Play(Cut.bCollapsed ? TEXT("Collapse") : TEXT("Break"), Middle);
		}
		// Only now: what burns has looked for its place on the finished heap.
		if (Cut.bCollapsed && !Ruin.bReplay)
		{
			for (const FZoomiesCut::FBlock& Block : Cut.Blocks)
			{
				if (Block.bHeap)
				{
					Actor->Raise(Block.Index, 260.f);
				}
			}
		}
		const APlayerController* Player = GetWorld()->GetFirstPlayerController();
		const FVector Eye = Player && Player->PlayerCameraManager ? Player->PlayerCameraManager->GetCameraLocation() : Actor->GetActorLocation();
		// What the beam cut glows, and now and then it burns on. From far away it takes a bigger fire to see that anything happened.
		for (const FVector4& Spot : Ruin.Hot)
		{
			Actor->Heat(FVector(Spot), float(Spot.W));
			if (!Cut.bCollapsed && !Ruin.bReplay)
			{
				const FVector Hole = Actor->GetActorTransform().TransformPosition(FVector(Spot));
				const float Far = float(FMath::Clamp(FVector::Dist(Eye, Hole) / 9000.0, 1.0, 3.5));
				const float Luck = Dice.in(0.f, 1.f);
				if (Luck < 0.3f + 0.12f * Far)
				{
					// It burns on the floor behind the hole, where the rubble lies, not in the air between its edges.
					const FVector Inside = Hole - Ruin.LastNormal * (FMath::Abs(Ruin.LastNormal.Z) > 0.35 ? 40.0 : Spot.W * 0.9);
					FHitResult Floor;
					if (Actor->ActorLineTraceSingle(Floor, Inside, Inside - FVector(0.0, 0.0, 900.0), ECC_Visibility, FCollisionQueryParams()))
					{
						Effects()->Burn(Floor.ImpactPoint + FVector(0.0, 0.0, 25.0), nullptr, Dice.in(0.5f, 1.25f) * Far, Dice.in(25.f, 50.f), Ruin.Key);
					}
				}
				else if (Luck < 0.75f)
				{
					// Small flames lick along the edge for a while.
					const FVector Side = FVector::CrossProduct(Ruin.LastNormal, FMath::Abs(Ruin.LastNormal.Z) < 0.9 ? FVector::UpVector : FVector::ForwardVector).GetSafeNormal();
					const FVector Edge = Side.RotateAngleAxis(Dice.in(0.f, 360.f), Ruin.LastNormal) * Spot.W * Dice.in(0.95f, 1.2f);
					Effects()->Burn(Hole + Edge, nullptr, Dice.in(0.22f, 0.42f) * Far, Dice.in(9.f, 22.f), Ruin.Key);
				}
			}
		}
		Ruin.Hot.Reset();
		int32 Panes = 0;
		for (const FZoomiesCut::FGlass& Glass : Cut.Glass)
		{
			if (Panes++ >= 10)
			{
				break;
			}
			const FTransform& At = Actor->GetActorTransform();
			Effects()->Throw(zbeam::Bit::Glass, FMath::Clamp(int32(Glass.Area * 12.f), 3, 14), At.TransformPosition(Glass.At), At.TransformVectorNoScale(Glass.Normal), 4.f);
			if (Panes == 1)
			{
				Effects()->Play(TEXT("Glass"), At.TransformPosition(Glass.At), 0.7f);
			}
		}
		Ruin.Pieces.Reset();
		Ruin.Cut.Reset();
		Ruin.bReplay = false;
	}
}

void UZoomiesDamage::Collapsed(const FZoomiesRuinState& Ruin, const FVector& Fell)
{
	AZoomiesEffects* Show = Effects();
	zbreak::Dice& Dice = State->Dice;
	AZoomiesRuin* Actor = Ruin.Actor.Get();
	const FBox Around = Actor ? Actor->GetComponentsBoundingBox(true) : FBox(Fell, Fell);
	const FVector Middle = Around.GetCenter();
	const float Wide = float(FMath::Clamp(Around.GetExtent().Size2D() * 0.01, 5.0, 30.0));
	// Dust bursts out on all sides, low, and rises in the middle.
	constexpr int32 Puffs = 44;
	for (int32 I = 0; I < Puffs; I++)
	{
		const float Turn = (I + Dice.in(0.f, 1.f)) * UE_TWO_PI / Puffs, Far = FMath::Sqrt(Dice.in(0.04f, 1.f));
		const FVector Out(FMath::Cos(Turn), FMath::Sin(Turn), 0.f);
		const FVector At(Middle.X + Out.X * Around.GetExtent().X * Far, Middle.Y + Out.Y * Around.GetExtent().Y * Far, Around.Min.Z + 100.0 + Dice.in(0.f, 350.f) * (1.0 - 0.7 * Far));
		Show->Throw(zbeam::Bit::Dust, 1, At, Out + FVector(0.0, 0.0, 0.3 * (1.0 - Far)), (4.f + Wide * 0.35f) * Dice.in(0.4f, 1.f), 0.8f + Wide * 0.06f);
	}
	// And a great cloud of it goes up and drifts away.
	for (int32 I = 0; I < 26; I++)
	{
		const float Turn = Dice.in(0.f, UE_TWO_PI), Far = Dice.in(0.f, 0.9f);
		const FVector Out(FMath::Cos(Turn), FMath::Sin(Turn), 0.f);
		Show->Throw(zbeam::Bit::Billow, 1, FVector(Middle.X + Out.X * Around.GetExtent().X * Far, Middle.Y + Out.Y * Around.GetExtent().Y * Far, Around.Min.Z + Dice.in(150.f, 550.f)),
			Out * 0.7 + FVector(0.0, 0.0, Dice.in(0.3f, 1.3f)), (3.5f + Wide * 0.3f) * Dice.in(0.5f, 1.f), 0.7f + Wide * 0.05f);
	}
	Show->Settle(FVector(Middle.X, Middle.Y, Around.Min.Z + 60.0), FVector2D(Around.GetExtent().X + 450.0, Around.GetExtent().Y + 450.0));
	Show->Rumble(Middle, 0.5f + Wide * 0.06f);

	// What burnt in the walls goes on in the heap.
	Show->Douse(Ruin.Key);
	for (int32 I = 0, Lit = 0; I < 24 && Lit < 6 && Actor; I++)
	{
		const FVector Extent = Around.GetExtent() * 0.5;
		const FVector Over(Middle.X + Dice.in(-1.f, 1.f) * Extent.X, Middle.Y + Dice.in(-1.f, 1.f) * Extent.Y, Around.Max.Z + 1500.0);
		FHitResult Hit;
		// The heap alone is asked: pieces still falling would be in the way.
		if (Actor->ActorLineTraceSingle(Hit, Over, FVector(Over.X, Over.Y, Around.Min.Z - 500.0), ECC_Visibility, FCollisionQueryParams()))
		{
			Lit++;
			const float Size = Dice.in(0.55f, 1.35f);
			Show->Burn(Hit.ImpactPoint, nullptr, Size, Dice.in(35.f, 80.f), Ruin.Key);
			Actor->Blacken(Actor->GetActorTransform().InverseTransformPosition(Hit.ImpactPoint), 190.f + 130.f * Size);
		}
	}
}

// ---------------------------------------------------------------- cars, trees, loose things, ground

void UZoomiesDamage::Explode(const FZoomiesFound& Found)
{
	IZoomiesBreakable* Breakable = AsBreakable(Found.Breakable);
	UStaticMesh* Mesh = Found.Target.Mesh.Get();
	const FVector At = Found.Hit.ImpactPoint;
	AZoomiesEffects* Show = Effects();
	Show->Explode(At);
	Show->Rumble(At, 1.f);
	Show->Throw(zbeam::Bit::Glass, 20, At, FVector::UpVector, 7.f);
	Show->Flash(At, 6.f);
	Show->Play(TEXT("Blast"), At);
	Show->Mark(FVector(At.X, At.Y, Found.Target.Transform.GetLocation().Z), FVector::UpVector, nullptr, 350.f, false);
	if (!State || !Breakable || !Mesh)
	{
		return;
	}
	Breakable->SetTargetHidden(Found.Target.Key, true);
	State->Hidden.Add(Found.Target.Key, Found.Breakable);
	State->Book.open(Found.Target.Key, zbeam::Kind::Car);

	AZoomiesRubble* Wreck = TakeRubble();
	if (!Wreck)
	{
		return;
	}
	const FBoxSphereBounds Bounds = Mesh->GetBounds();
	const FTransform& Place = Found.Target.Transform;
	const FVector Scale = Place.GetScale3D();
	Wreck->SetBody(Bounds.BoxExtent * Scale.GetAbs(), 1300.f);
	Wreck->SetActorTransform(FTransform(Place.GetRotation(), Place.TransformPosition(Bounds.Origin)), false, nullptr, ETeleportType::TeleportPhysics);
	Wreck->Model->SetStaticMesh(Mesh);
	Wreck->Model->SetRelativeTransform(FTransform(FQuat::Identity, -Bounds.Origin * Scale, Scale));
	for (int32 I = 0; I < Found.Target.Materials.Num(); I++)
	{
		Wreck->Model->SetMaterial(I, Found.Target.Materials[I].Get());
	}
	Wreck->Char();
	Wreck->Tags.Reset();
	zbreak::Dice& Dice = State->Dice;
	Wreck->Let(FVector(Dice.in(-150.f, 150.f), Dice.in(-150.f, 150.f), Dice.in(650.f, 950.f)), FVector(Dice.in(-220.f, 220.f), Dice.in(-160.f, 160.f), Dice.in(-60.f, 60.f)));
	Wreck->Keep = 90.f;
	Show->Burn(Wreck->GetActorLocation(), Wreck->Body, 1.4f, 25.f);

	// The blast shoves whatever is loose nearby.
	TArray<FOverlapResult> Near;
	if (GetWorld()->OverlapMultiByObjectType(Near, At, FQuat::Identity, FCollisionObjectQueryParams(ECC_PhysicsBody), FCollisionShape::MakeSphere(900.f)))
	{
		for (const FOverlapResult& One : Near)
		{
			UPrimitiveComponent* Loose = One.GetComponent();
			if (Loose && Loose != Wreck->Body && Loose->IsSimulatingPhysics())
			{
				Loose->AddRadialImpulse(At, 900.f, 700.f, ERadialImpulseFalloff::RIF_Linear, true);
			}
		}
	}
}

void UZoomiesDamage::Ignite(const FZoomiesFound& Found)
{
	const FVector At = Found.Hit.ImpactPoint;
	Effects()->Burn(At, nullptr, 0.8f, 3.f);
	Effects()->Burn(At + FVector(0.0, 0.0, 220.0), nullptr, 1.2f, 2.5f);
	Effects()->Play(TEXT("Ignite"), At, 0.8f);
}

void UZoomiesDamage::Topple(const FZoomiesFound& Found)
{
	IZoomiesBreakable* Breakable = AsBreakable(Found.Breakable);
	UStaticMesh* Mesh = Found.Target.Mesh.Get();
	AZoomiesRubble* Tree = State && Breakable && Mesh ? TakeRubble() : nullptr;
	if (!Tree)
	{
		return;
	}
	Breakable->SetTargetHidden(Found.Target.Key, true);
	State->Hidden.Add(Found.Target.Key, Found.Breakable);
	State->Book.open(Found.Target.Key, zbeam::Kind::Tree);

	const FTransform& Place = Found.Target.Transform;
	Tree->Model->SetStaticMesh(Mesh);
	Tree->Model->SetRelativeTransform(FTransform(FQuat::Identity, FVector::ZeroVector, Place.GetScale3D()));
	for (int32 I = 0; I < Found.Target.Materials.Num(); I++)
	{
		Tree->Model->SetMaterial(I, Found.Target.Materials[I].Get());
	}
	Tree->Char();
	Tree->SetActorTransform(FTransform(Place.GetRotation(), Place.GetLocation()), false, nullptr, ETeleportType::TeleportPhysics);
	Tree->SetActorHiddenInGame(false);
	Tree->Phase = AZoomiesRubble::EPhase::Settled;
	Tree->Age = 0.f;
	Tree->Keep = 40.f;

	FZoomiesFallen& Fall = State->Fallen.AddDefaulted_GetRef();
	Fall.Tree = Tree;
	Fall.Upright = Tree->GetActorTransform();
	// Over, away from him.
	const FVector Away = FVector(Found.Direction.X, Found.Direction.Y, 0.0).GetSafeNormal(UE_SMALL_NUMBER, FVector::ForwardVector);
	Fall.Axis = FVector::CrossProduct(FVector::UpVector, Away);
	const float Height = float(Mesh->GetBounds().BoxExtent.Z * 2.0 * Place.GetScale3D().Z);
	Fall.Topple.height = Height * 0.01f;
	Effects()->Burn(Place.GetLocation() + FVector(0.0, 0.0, Height * 0.45), Tree->Body, 1.6f, 14.f);
	Effects()->Burn(Place.GetLocation() + FVector(0.0, 0.0, Height * 0.75), Tree->Body, 1.8f, 11.f);
	Effects()->Play(TEXT("Creak"), Place.GetLocation());
}

void UZoomiesDamage::TickFallen(float DeltaTime)
{
	for (int32 I = State->Fallen.Num() - 1; I >= 0; I--)
	{
		FZoomiesFallen& Fall = State->Fallen[I];
		AZoomiesRubble* Tree = Fall.Tree.Get();
		// Its place may have been given to another piece.
		if (!Tree || Tree->Phase != AZoomiesRubble::EPhase::Settled)
		{
			State->Fallen.RemoveAt(I);
			continue;
		}
		const float Before = Fall.Topple.speed;
		Fall.Topple.step(DeltaTime);
		const FQuat Turn(Fall.Axis, Fall.Topple.angle);
		Tree->SetActorRotation(Turn * Fall.Upright.GetRotation());
		if (Before > 0.3f && Fall.Topple.speed < 0.f)
		{
			const FVector Top = Fall.Upright.GetLocation() + Turn.RotateVector(FVector::UpVector) * Fall.Topple.height * 60.0;
			Effects()->Throw(zbeam::Bit::Dust, 6, Top, FVector::UpVector * 0.2, 5.f, 0.7f);
			Effects()->Rumble(Top, 0.35f);
			Effects()->Throw(zbeam::Bit::Spark, 30, Top, FVector::UpVector, 8.f);
			Effects()->Play(TEXT("Thump"), Top);
		}
		if (Fall.Topple.down)
		{
			State->Fallen.RemoveAt(I);
		}
	}
}

void UZoomiesDamage::Shove(const FZoomiesFound& Found, float Speed)
{
	UPrimitiveComponent* Loose = Found.Hit.GetComponent();
	if (Loose && Loose->IsSimulatingPhysics())
	{
		Loose->AddImpulseAtLocation(Found.Direction * Speed * Loose->GetMass(), Found.Hit.ImpactPoint);
	}
	Effects()->Throw(zbeam::Bit::Spark, 8, Found.Hit.ImpactPoint, Found.Hit.ImpactNormal, 6.f);
}

void UZoomiesDamage::Scorch(const FZoomiesFound& Found, float Size)
{
	Effects()->Mark(Found.Hit.ImpactPoint, Found.Hit.ImpactNormal, Found.Hit.GetComponent(), Size, false);
	Effects()->Mark(Found.Hit.ImpactPoint, Found.Hit.ImpactNormal, Found.Hit.GetComponent(), Size * 0.6f, true);
}

void UZoomiesDamage::Crater(const FZoomiesFound& Found)
{
	const FVector At = Found.Hit.ImpactPoint;
	Effects()->Throw(zbeam::Bit::Grit, 7, At, Found.Hit.ImpactNormal, 7.f);
	Effects()->Throw(zbeam::Bit::Dust, 1, At, Found.Hit.ImpactNormal, 3.f, 0.4f);
}

void UZoomiesDamage::Steam(const FZoomiesFound& Found)
{
	Effects()->Throw(zbeam::Bit::Steam, 3, Found.Hit.ImpactPoint, FVector::UpVector, 9.f);
}

void UZoomiesDamage::Sparks(const FVector& At, const FVector& Normal, float DeltaTime)
{
	if (!State)
	{
		return;
	}
	State->SparksDue += FMath::Min(DeltaTime, 0.1f) * 70.f;
	// In handfuls: each looks once for the floor below.
	if (State->SparksDue >= 4.f)
	{
		Effects()->Throw(zbeam::Bit::Spark, int32(State->SparksDue), At, Normal, 9.f);
		State->SparksDue = 0.f;
	}
}

// ---------------------------------------------------------------- news from others

void UZoomiesDamage::HandleStruck(const FZoomiesImpact& Impact)
{
	if (!State || Impact.Kilojoules <= 0.f)
	{
		return;
	}
	const FZoomiesFound Found = Identify(Impact.Hit, Impact.Direction);
	if (Impact.bRadial)
	{
		// A boom over a city reaches hundreds of buildings. Only a few near ones lose their windows.
		int32 Busy = 0;
		for (const auto& Pair : State->Ruins)
		{
			Busy += Pair.Value->Job.IsValid() || Pair.Value->Waiting.Num() > 0 ? 1 : 0;
		}
		if (Busy >= 4 || Found.Target.Kind != EZoomiesKind::Building)
		{
			return;
		}
		const int32 Before = State->Ruins.Contains(Found.Target.Key) ? State->Ruins[Found.Target.Key]->Waiting.Num() : 0;
		Break(Found, 800.f);
		if (const TSharedPtr<FZoomiesRuinState>* Ruin = State->Ruins.Find(Found.Target.Key))
		{
			if ((*Ruin)->Waiting.Num() > Before)
			{
				(*Ruin)->Waiting.Last().glassOnly = true;
				State->Book.open(Found.Target.Key, zbeam::Kind::Building).hits.back().glassOnly = true;
			}
		}
		return;
	}
	switch (Found.Target.Kind)
	{
	case EZoomiesKind::Building:
		// One metre at 100 kJ, growing with the cube root.
		Break(Found, FMath::Clamp(100.f * FMath::Pow(Impact.Kilojoules / 100.f, 1.f / 3.f), 40.f, 500.f));
		break;
	case EZoomiesKind::Car:
		if (Impact.Kilojoules > 150.f)
		{
			Explode(Found);
		}
		break;
	case EZoomiesKind::Tree:
		if (Impact.Kilojoules > 60.f)
		{
			Topple(Found);
		}
		break;
	default:
		break;
	}
}

void UZoomiesDamage::HandleLoaded(UObject* Breakable, TConstArrayView<uint64> Keys)
{
	IZoomiesBreakable* Source = Cast<IZoomiesBreakable>(Breakable);
	if (!State || !Source || State->Book.size() == 0)
	{
		return;
	}
	for (const uint64 Key : Keys)
	{
		const zbeam::Book::Entry* Entry = State->Book.find(Key);
		FZoomiesTarget Target;
		if (!Entry || State->Ruins.Contains(Key) || !Source->FindTarget(Key, Target))
		{
			continue;
		}
		if (Entry->kind != zbeam::Kind::Building)
		{
			Source->SetTargetHidden(Key, true);
			State->Hidden.Add(Key, Breakable);
			continue;
		}
		TSharedPtr<FZoomiesRuinState> Ruin = MakeShared<FZoomiesRuinState>();
		Ruin->Key = Key;
		Ruin->Breakable = Breakable;
		Ruin->Transform = Target.Transform;
		Ruin->bReplay = true;
		for (const zbreak::Hit& Hit : Entry->hits)
		{
			Ruin->Waiting.Add(Hit);
		}
		State->Ruins.Add(Key, Ruin);
	}
}

void UZoomiesDamage::HandleUnloaded(TConstArrayView<uint64> Keys)
{
	if (!State)
	{
		return;
	}
	for (const uint64 Key : Keys)
	{
		State->Hidden.Remove(Key);
		if (EffectsActor)
		{
			EffectsActor->Douse(Key);
		}
		TSharedPtr<FZoomiesRuinState> Ruin;
		if (State->Ruins.RemoveAndCopyValue(Key, Ruin))
		{
			for (AZoomiesRubble* Slab : Ruin->Pieces)
			{
				Slab->Free();
			}
			if (AZoomiesRuin* Actor = Ruin->Actor.Get())
			{
				Actor->Destroy();
			}
		}
	}
}

void UZoomiesDamage::MendAll()
{
	if (!State)
	{
		return;
	}
	for (const auto& Pair : State->Ruins)
	{
		if (IZoomiesBreakable* Breakable = AsBreakable(Pair.Value->Breakable))
		{
			Breakable->SetTargetHidden(Pair.Key, false);
		}
		if (AZoomiesRuin* Actor = Pair.Value->Actor.Get())
		{
			Actor->Destroy();
		}
	}
	for (const auto& Pair : State->Hidden)
	{
		if (IZoomiesBreakable* Breakable = AsBreakable(Pair.Value))
		{
			Breakable->SetTargetHidden(Pair.Key, false);
		}
	}
	for (AZoomiesRubble* Piece : Rubble)
	{
		Piece->Free();
	}
	State->Ruins.Empty();
	State->Hidden.Empty();
	State->Fallen.Empty();
	State->Book.clear();
	Effects()->Clear();
}

void UZoomiesDamage::HandleOrigin(const FTransform& OldToNew)
{
	if (!State)
	{
		return;
	}
	for (const auto& Pair : State->Ruins)
	{
		Pair.Value->Transform = Pair.Value->Transform * OldToNew;
		if (AZoomiesRuin* Actor = Pair.Value->Actor.Get())
		{
			Actor->SetActorTransform(Pair.Value->Transform, false, nullptr, ETeleportType::TeleportPhysics);
		}
		// Pieces that wait for their hole would appear in the old place.
		for (AZoomiesRubble* Slab : Pair.Value->Pieces)
		{
			Slab->SetActorTransform(Slab->GetActorTransform() * OldToNew, false, nullptr, ETeleportType::TeleportPhysics);
		}
	}
	// The origin only moves on a new drop or from high up, so loose things are out of sight.
	for (AZoomiesRubble* Piece : Rubble)
	{
		if (Piece->Phase != AZoomiesRubble::EPhase::Ready)
		{
			Piece->Free();
		}
	}
	State->Fallen.Empty();
	if (EffectsActor)
	{
		EffectsActor->Clear();
	}
}

void UZoomiesDamage::Tick(float DeltaTime)
{
	Super::Tick(DeltaTime);
	if (!State)
	{
		return;
	}
	State->Frame = FMath::Lerp(State->Frame, FMath::Min(DeltaTime, 0.1f), 0.05f);
	TickRuins();
	TickFallen(DeltaTime);
	for (AZoomiesRubble* Piece : Rubble)
	{
		if (Piece->Step(DeltaTime))
		{
			const FVector At = Piece->GetActorLocation();
			Effects()->Throw(zbeam::Bit::Dust, 1, At, FVector::UpVector, 1.5f, 0.45f);
			Effects()->Throw(zbeam::Bit::Grit, 3, At, FVector::UpVector, 4.f);
			Effects()->Play(TEXT("Thump"), At, 0.6f);
		}
	}
}
