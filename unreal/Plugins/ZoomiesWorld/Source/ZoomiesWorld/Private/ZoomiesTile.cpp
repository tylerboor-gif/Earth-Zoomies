#include "ZoomiesTile.h"

#include "Async/Async.h"
#include "CollisionQueryParams.h"
#include "Components/HierarchicalInstancedStaticMeshComponent.h"
#include "Components/SceneComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Engine/HitResult.h"
#include "Engine/StaticMesh.h"
#include "Engine/Texture2D.h"
#include "Engine/World.h"
#include "HAL/PlatformTime.h"
#include "HomeThreads.h"
#include "Materials/MaterialInstanceDynamic.h"
#include "PhysicsEngine/BodySetup.h"
#include "PlaceMeshes.h"
#include "TextureResource.h"
#include "TimerManager.h"
#include "ZoomiesEarth.h"
#include "ZoomiesPlaces.h"
#include "ZoomiesTerrainSubsystem.h"
#include "ZoomiesWork.h"
#include "ZoomiesWorldLog.h"

using namespace ZoomiesPlace;

namespace
{
	constexpr int32 Across = 8;
	// Metres from the player to the middle of a block, which is some 230 m wide.
	constexpr double FullWithin = 260.0, MiddleWithin = 850.0, Slack = 60.0;
	// Kilojoules to burst through the wall of a home, and of anything larger.
	const TCHAR* const HomeTag = TEXT("ZoomiesBreakable=40");
	const TCHAR* const LargeTag = TEXT("ZoomiesBreakable=160");
	const TCHAR* const TreeTag = TEXT("ZoomiesBreakable=60");
	// ZoomiesDamage.cpp blows a car up above the same number.
	const TCHAR* const CarTag = TEXT("ZoomiesBreakable=150");
	// Metres up to which parked cars are drawn.
	constexpr float CarReach = 900.f;
	// Metres up to which there are trunks to run into, and up to which wires are drawn, both to the middle of a block.
	constexpr double TrunksWithin = 420.0;
	constexpr float WireReach = 480.f;
	constexpr int32 TreeKindCount = 16;
	// Shrubs, by their place in src/plants/species.js.
	bool IsLow(int32 Kind) { return Kind == 13 || Kind == 14; }

	/** What the laser needs to know about each slot: its part, how thick in centimetres, and kilograms per cubic metre. */
	FZoomiesSkinSlot SkinOf(uint32 Slot)
	{
		FZoomiesSkinSlot Out;
		Out.Material = PlaceMeshes::MaterialOf(Slot);
		const auto Set = [&Out](EZoomiesSkin Skin, float Thickness, float Density) { Out.Skin = Skin; Out.Thickness = Thickness; Out.Density = Density; };
		switch (static_cast<ESlot>(Slot))
		{
		case ESlot::Glass: Set(EZoomiesSkin::Glass, 1.f, 2500.f); break;
		case ESlot::Trim:
		case ESlot::Door:
		case ESlot::Soil:
		case ESlot::Paving: Set(EZoomiesSkin::Detail, 4.f, 600.f); break;
		case ESlot::Foundation: Set(EZoomiesSkin::Foundation, 25.f, 2300.f); break;
		case ESlot::RoofShingle:
		case ESlot::RoofTile:
		case ESlot::RoofMetal: Set(EZoomiesSkin::Roof, 20.f, 250.f); break;
		case ESlot::RoofFlat: Set(EZoomiesSkin::Roof, 30.f, 900.f); break;
		case ESlot::Siding:
		case ESlot::Battens:
		case ESlot::Shakes:
		case ESlot::Barn: Set(EZoomiesSkin::Wall, 16.f, 180.f); break;
		case ESlot::Metal: Set(EZoomiesSkin::Wall, 12.f, 400.f); break;
		default: Set(EZoomiesSkin::Wall, 28.f, 1700.f); break;
		}
		return Out;
	}

	bool IsHome(uint32 Kind) { return Kind >= 1 && Kind <= 5; }
}

struct AZoomiesTile::FPrepared
{
	TSharedPtr<FPlace> From;
	TSharedPtr<PlaceMeshes::FMade> Made;
	int32 Block = INDEX_NONE;
	int32 Building = INDEX_NONE;
	ELevel Level = ELevel::Bare;
	int32 Version = 0;
	// bFirst: the tile does not stand before this is shown.
	TArray<uint8> Paved;
	bool bSolid = false, bLand = false, bFirst = false, bWire = false, bWater = false, bDrives = false, bFlat = false;
};

AZoomiesTile::AZoomiesTile()
{
	PrimaryActorTick.bCanEverTick = false;
	SetRootComponent(CreateDefaultSubobject<USceneComponent>(TEXT("Middle")));
	RootComponent->SetMobility(EComponentMobility::Movable);
	CreateDefaultSubobject<UZoomiesBreakableComponent>(TEXT("Breakable"));
}

void AZoomiesTile::Open(TSharedRef<FPlace> InPlace, bool bQuietly)
{
	bReported = !bQuietly;
	Place_ = InPlace;
	Street = InPlace;
	// The ground below shows the same place, until this one is finished.
	SetActorHiddenInGame(true);
	Blocks.SetNum(Across * Across);
	const double Wide = InPlace->Wide / Across, High = InPlace->High / Across;
	for (int32 I = 0; I < Blocks.Num(); I++) Blocks[I].Middle = FVector2D((I % Across + .5) * Wide - InPlace->Wide / 2, (I / Across + .5) * High - InPlace->High / 2);
	for (int32 I = 0; I < static_cast<int32>(InPlace->BuildingCount); I++)
	{
		const FBuilding& One = InPlace->Buildings[I];
		ByKey.Add(One.Key, I);
		if (Blocks.IsValidIndex(One.Block)) Blocks[One.Block].Buildings.Add(I);
	}
	Place();
	Opened = FPlatformTime::Seconds();
	Came = GetWorld()->GetTimeSeconds();
	// Poles and wires may come when it stands already.
	Left = static_cast<int32>(InPlace->Land.size() + InPlace->Far.size() + InPlace->Roads.size() + InPlace->Water.size());
	All = Left;
	for (const FMeshView& Mesh : InPlace->Land) PrepareLater(InPlace, Mesh, INDEX_NONE, INDEX_NONE, ELevel::Bare, true);
	for (const FMeshView& Mesh : InPlace->Far) PrepareLater(InPlace, Mesh, static_cast<int32>(Mesh.Id), INDEX_NONE, ELevel::Bare, true);
	for (const FMeshView& Mesh : InPlace->Roads) PrepareLater(InPlace, Mesh, INDEX_NONE, INDEX_NONE, ELevel::Bare, true);
	for (const FMeshView& Mesh : InPlace->Water) PrepareLater(InPlace, Mesh, INDEX_NONE, INDEX_NONE, ELevel::Bare, true);
	for (const FMeshView& Mesh : InPlace->Things) PrepareLater(InPlace, Mesh, INDEX_NONE, INDEX_NONE, ELevel::Bare, true);
	for (const FMeshView& Mesh : InPlace->Wires) PrepareLater(InPlace, Mesh, INDEX_NONE, INDEX_NONE, ELevel::Bare, false);
	Report();
}

void AZoomiesTile::Report()
{
	UZoomiesBreakEvents* const Events = Listeners();
	if (!Events) return;
	TArray<uint64> Keys, Standing;
	ByKey.GenerateKeyArray(Keys);
	Trees.GenerateKeyArray(Standing);
	Keys.Append(Standing);
	Parked.GenerateKeyArray(Standing);
	Keys.Append(Standing);
	Events->TargetsLoaded(this, Keys);
}

UZoomiesBreakEvents* AZoomiesTile::Listeners() const
{
	return bReported ? UZoomiesBreakEvents::Get(this) : nullptr;
}

bool AZoomiesTile::CanReplace(const AZoomiesTile& Old, const FVector& Player) const
{
	if (!Stands(Player)) return false;
	// Something may never come, such as the trees. By the clock of the game: when frames are slow, all of it takes longer.
	if (GetWorld()->GetTimeSeconds() - Came > 90.0) return true;
	if (PhotoSize < Old.PhotoSize || Street || Seeds || (Groves.IsEmpty() && !Old.Groves.IsEmpty()) || !Waiting.IsEmpty()) return false;
	for (const TPair<int32, FNear>& One : Near) if (One.Value.bComing) return false;
	return true;
}

void AZoomiesTile::Replace(AZoomiesTile* Old)
{
	if (Old)
	{
		Old->GiveUp();
		// First, since both know their homes and trees by the same numbers.
		Old->Unreport();
		Old->SetActorHiddenInGame(true);
		Old->SetActorEnableCollision(false);
	}
	SetActorHiddenInGame(false);
	if (bReported) return;
	bReported = true;
	Report();
}

void AZoomiesTile::Unreport()
{
	if (!bReported) return;
	bReported = false;
	if (UZoomiesBreakEvents* const Events = UZoomiesBreakEvents::Get(this))
	{
		TArray<uint64> Keys, Standing;
		ByKey.GenerateKeyArray(Keys);
		Trees.GenerateKeyArray(Standing);
		Keys.Append(Standing);
		Parked.GenerateKeyArray(Standing);
		Keys.Append(Standing);
		Events->TargetsUnloaded(Keys);
	}
}

void AZoomiesTile::EndPlay(const EEndPlayReason::Type Reason)
{
	Unreport();
	Super::EndPlay(Reason);
}

bool AZoomiesTile::Leave(double Until)
{
	const FZoomiesWork Doing(TEXT("homes: gone"));
	Unreport();
	TInlineComponentArray<UPrimitiveComponent*> Parts;
	GetComponents(Parts);
	// At least one each time.
	for (int32 I = Parts.Num() - 1; I >= 0; I--)
	{
		RemoveInstanceComponent(Parts[I]);
		if (UStaticMeshComponent* const Part = Cast<UStaticMeshComponent>(Parts[I])) PlaceMeshes::LetGo(Part);
		else Parts[I]->DestroyComponent();
		if (FPlatformTime::Seconds() > Until) return I == 0;
	}
	return true;
}

void AZoomiesTile::Place()
{
	const UZoomiesEarth* const Earth = UZoomiesEarth::Get(this);
	// Heights in the file are metres above the sea, so the tile itself stands at sea level.
	if (Earth && Place_) SetActorTransform(Earth->PlaceToWorld(Place_->Lon, Place_->Lat, 0.0));
}

void AZoomiesTile::Add(TSharedRef<FPlace> More)
{
	for (const FMeshView& Mesh : More->Middle) PrepareLater(More, Mesh, static_cast<int32>(Mesh.Id), INDEX_NONE, ELevel::Middle, false);
	for (int32 I = 0; I < static_cast<int32>(More->Near.size()); I++)
	{
		const FMeshView& Mesh = More->Near[I];
		const int32* const Building = ByKey.Find(Mesh.Id);
		if (!Building) continue;
		FNear& One = Near.FindOrAdd(*Building);
		if (One.Place && !One.bStale) continue;
		One.bStale = false;
		One.bComing = true;
		One.Skin.Reset();
		One.Place = More;
		One.Mesh = I;
		PrepareLater(More, Mesh, Place_->Buildings[*Building].Block, *Building, ELevel::Full, true);
	}
}

void AZoomiesTile::Improve(TSharedRef<FPlace> Better)
{
	// The same streets give the same buildings in the same order, and sheds that only the laser scan knows come after them.
	// Should the map have changed meanwhile, the old roofs stay.
	if (!Place_) return;
	bool bSame = Better->BuildingCount >= Place_->BuildingCount;
	for (size_t I = 0; bSame && I < Place_->BuildingCount; I++) bSame = Better->Buildings[I].Key == Place_->Buildings[I].Key;
	if (!bSame)
	{
		UE_LOG(LogZoomiesWorld, Warning, TEXT("Tile %d/%d stays as it is: the better one has other buildings."), Place_->X, Place_->Y);
		return;
	}

	// Sidewalks, which only the photograph shows.
	if (!bWalked) for (const FMeshView& Mesh : Better->Roads) if (Mesh.Id != 1) bWalked = true, PrepareLater(Better, Mesh, INDEX_NONE, INDEX_NONE, ELevel::Bare, false);
	// Ponds that the street map lacks. A better tile brings them once, with the photograph that proved them.
	for (const FMeshView& Mesh : Better->Water) PrepareLater(Better, Mesh, INDEX_NONE, INDEX_NONE, ELevel::Bare, true);
	// Drives where the photograph shows them, with their cars. Once he has wrecked one of the old cars, they stay.
	bool bHit = false;
	for (const TPair<uint64, FTransform>& One : Parked) bHit |= Felled.Contains(One.Key);
	if ((Better->Cars.Count || Better->Props.Count) && !bHit)
	{
		bool bAny = false;
		for (const FMeshView& Mesh : Better->Roads) if (Mesh.Id == 1) bAny = true, PrepareLater(Better, Mesh, INDEX_NONE, INDEX_NONE, ELevel::Bare, true);
		if (!bAny) Drop(Drives);
		Refurnish(Better);
	}
	TArray<uint64> Changed;
	TArray<const FMeshView*> Meshes;
	for (const FMeshView& Mesh : Better->Far)
	{
		const int32 Index = static_cast<int32>(Mesh.Id);
		// Whatever was hit stays as it is.
		if (!Blocks.IsValidIndex(Index) || Blocks[Index].bPinned) continue;
		FBlock& Block = Blocks[Index];
		Block.Version++;
		Block.bAskedMiddle = Block.bAskedFull = false;
		Block.bStaleWindows = true;
		for (const int32 Building : Block.Buildings)
		{
			Changed.Add(KeyOf(Building));
			if (FNear* const One = Near.Find(Building)) One->bStale = true, One->bComing = false;
		}
		Meshes.Add(&Mesh);
	}
	if (Meshes.IsEmpty()) return;
	UZoomiesBreakEvents* const Events = Listeners();
	if (Events) Events->TargetsUnloaded(Changed);
	for (size_t I = Place_->BuildingCount; I < Better->BuildingCount; I++)
	{
		const FBuilding& One = Better->Buildings[I];
		// A block that was hit isn't drawn again, so nothing new stands in it.
		if (!Blocks.IsValidIndex(One.Block) || Blocks[One.Block].bPinned || ByKey.Contains(One.Key)) continue;
		ByKey.Add(One.Key, static_cast<int32>(I));
		Blocks[One.Block].Buildings.Add(static_cast<int32>(I));
		Changed.Add(One.Key);
	}
	Place_ = Better;
	bThin = false;
	if (Events) Events->TargetsLoaded(this, Changed);
	for (const FMeshView* const Mesh : Meshes) PrepareLater(Better, *Mesh, static_cast<int32>(Mesh->Id), INDEX_NONE, ELevel::Bare, true);
}

void AZoomiesTile::Drop(TWeakObjectPtr<UStaticMeshComponent>& Component)
{
	if (UStaticMeshComponent* const Old = Component.Get())
	{
		ByComponent.Remove(Old);
		RemoveInstanceComponent(Old);
		PlaceMeshes::LetGo(Old);
	}
	Component.Reset();
}

int32 AZoomiesTile::WantsPhoto(const FVector& Player, bool bStanding)
{
	if (!Place_ || FPlatformTime::Seconds() < PhotoAgain) return 0;
	const FVector Local = GetActorTransform().InverseTransformPosition(Player) / 100.0;
	const double East = FMath::Max(FMath::Abs(Local.X) - Place_->Wide / 2, 0.0), North = FMath::Max(FMath::Abs(Local.Y) - Place_->High / 2, 0.0), Up = bStanding ? 0.0 : Local.Z - Place_->GroundAt(Local.X, -Local.Y);
	// 18 is about half a metre for each pixel and takes 85 MB, so only what lies close gets it.
	const int32 Zoom = AskedPhoto && East * East + North * North + Up * Up < 600.0 * 600.0 ? 18 : 17;
	if (Zoom <= AskedPhoto) return 0;
	AskedPhoto = Zoom;
	return Zoom;
}

void AZoomiesTile::MissPhoto()
{
	// A few times more, and each time later. The coarse one stays until then.
	AskedPhoto = PhotoSize > 0 ? 17 : 0;
	PhotoAgain = FPlatformTime::Seconds() + (++Missed < 6 ? 3.0 * Missed : 600.0);
}

bool AZoomiesTile::Stands(const FVector& Player) const
{
	if (!Place_ || Left > 0) return false;
	if (Photo) return true;
	// Without its photograph the ground is one plain green, which shows from above. Whoever is about to land needs the homes more.
	const FVector Local = GetActorTransform().InverseTransformPosition(Player) / 100.0;
	const bool bClose = FMath::Abs(Local.X) < Place_->Wide / 2 + 300.0 && FMath::Abs(Local.Y) < Place_->High / 2 + 300.0 && Local.Z - Place_->GroundAt(Local.X, -Local.Y) < 400.0;
	return FPlatformTime::Seconds() - Opened > (bClose ? 20.0 : 120.0);
}

FString AZoomiesTile::Times() const
{
	const auto Since = [this](double When) { return When > 0.0 ? FString::Printf(TEXT("%.1f"), When - Opened) : FString(TEXT("not yet")); };
	return FString::Printf(TEXT("then its buildings and streets drawn after %s, its photograph there after %s and drawn after %s"), *Since(Built), *Since(PhotoCame), *Since(PhotoDrawn));
}

void AZoomiesTile::Wear(std::shared_ptr<const std::vector<uint8_t>> Pixels, int32 Size)
{
	if (!Pixels || Size < 256 || !FMath::IsPowerOfTwo(Size) || Pixels->size() != size_t(Size) * Size * 4 || Size <= PhotoSize) return;
	if (!PhotoSize) PhotoCame = FPlatformTime::Seconds();
	PhotoSize = Size;
	// The ground keeps the colours that its yards and lawns were given, which fit those of the tile next to it.
	const bool bTuned = UZoomiesTerrain::Get(this) != nullptr;
	if (bTuned) TuneTo(Pixels, Size);
	if (!bTuned || Photo)
	{
		Print(Pixels, Size);
		return;
	}
	// The tones of the land around may need a few downloads, and he should not wait long for them.
	FTimerHandle Timer;
	GetWorldTimerManager().SetTimer(Timer, FTimerDelegate::CreateWeakLambda(this, [this, Pixels, Size] { if (!Printed) Print(Pixels, Size); }), 1.5f, false);
}

/** Has the terrain match a small copy of the photograph to the land around it, and keeps the ratio of the two for M_Ground. */
void AZoomiesTile::TuneTo(std::shared_ptr<const std::vector<uint8_t>> Pixels, int32 Size)
{
	constexpr int32 Small = 512, Cells = 32;
	if (Size < Small) return;
	struct FCopies { TArray<uint8> Before; };
	const TSharedRef<FCopies, ESPMode::ThreadSafe> Copies = MakeShared<FCopies, ESPMode::ThreadSafe>();
	const TSharedRef<TArray<uint8>, ESPMode::ThreadSafe> Rgba = MakeShared<TArray<uint8>, ESPMode::ThreadSafe>();
	const TWeakObjectPtr<AZoomiesTile> Weak(this);
	HomeThreads::Do(EQueuedWorkPriority::High, [Weak, Pixels, Size, Copies, Rgba]
	{
		const int32 Step = Size / Small;
		Rgba->SetNumUninitialized(Small * Small * 4);
		for (int32 Y = 0; Y < Small; Y++) for (int32 X = 0; X < Small; X++)
		{
			uint32 Sum[3] = {};
			for (int32 V = 0; V < Step; V++) for (int32 U = 0; U < Step; U++)
			{
				const uint8* const P = Pixels->data() + (size_t(Y * Step + V) * Size + X * Step + U) * 4;
				for (int32 C = 0; C < 3; C++) Sum[C] += P[C];
			}
			uint8* const To = Rgba->GetData() + (Y * Small + X) * 4;
			for (int32 C = 0; C < 3; C++) To[2 - C] = static_cast<uint8>(Sum[C] / (Step * Step));
			To[3] = 255;
		}
		Copies->Before = *Rgba;
		AsyncTask(ENamedThreads::GameThread, [Weak, Pixels, Size, Copies, Rgba]
		{
			const AZoomiesTile* const Self = Weak.Get();
			const UZoomiesTerrain* const Land = Self ? UZoomiesTerrain::Get(Self) : nullptr;
			if (!Land || !Self->Place_) return;
			Land->MatchPhoto(FIntPoint(Self->Place_->X, Self->Place_->Y), Rgba, Small, [Weak, Pixels, Size, Copies, Rgba]
			{
				HomeThreads::Do(EQueuedWorkPriority::High, [Weak, Pixels, Size, Copies, Rgba]
				{
					TUniquePtr<FTexturePlatformData> Data = PlaceMeshes::PrepareTones(Copies->Before, *Rgba, Small, Cells);
					// What he throws up when he lands has the colour of the ground there.
					constexpr int32 Step = Small / ColourCells;
					TArray<FColor> Colours;
					Colours.SetNumUninitialized(ColourCells * ColourCells);
					for (int32 Y = 0; Y < ColourCells; Y++) for (int32 X = 0; X < ColourCells; X++)
					{
						uint32 Sum[3] = {};
						for (int32 V = 0; V < Step; V++) for (int32 U = 0; U < Step; U++) for (int32 C = 0; C < 3; C++) Sum[C] += (*Rgba)[((Y * Step + V) * Small + X * Step + U) * 4 + C];
						Colours[Y * ColourCells + X] = FColor(Sum[0] / (Step * Step), Sum[1] / (Step * Step), Sum[2] / (Step * Step));
					}
					AsyncTask(ENamedThreads::GameThread, [Weak, Pixels, Size, Data = MoveTemp(Data), Colours = MoveTemp(Colours)]() mutable
					{
						AZoomiesTile* const Mine = Weak.Get();
						if (!Mine || Size != Mine->PhotoSize) return;
						Mine->Colours = MoveTemp(Colours);
						Mine->Tones = PlaceMeshes::FinishPicture(Mine, MoveTemp(Data));
						if (Mine->Printed) Mine->Dress();
						else Mine->Print(Pixels, Size);
					});
				});
			});
		});
	});
}

void AZoomiesTile::Print(std::shared_ptr<const std::vector<uint8_t>> Pixels, int32 Size)
{
	const int32 Turn = ++Printed;
	HomeThreads::Do(EQueuedWorkPriority::High, [Weak = TWeakObjectPtr<AZoomiesTile>(this), Pixels, Size, Turn]
	{
		TUniquePtr<FTexturePlatformData> Data = PlaceMeshes::PreparePicture(Pixels->data(), Size);
		AsyncTask(ENamedThreads::GameThread, [Weak, Size, Turn, Data = MoveTemp(Data)]() mutable
		{
			AZoomiesTile* const Self = Weak.Get();
			if (!Self || Size != Self->PhotoSize || Turn != Self->Printed) return;
			const FZoomiesWork Doing(TEXT("homes: photo"));
			Self->Photo = PlaceMeshes::FinishPicture(Self, MoveTemp(Data));
			if (Self->PhotoDrawn == 0.0) Self->PhotoDrawn = FPlatformTime::Seconds();
			Self->Dress();
		});
	});
}

void AZoomiesTile::SetOpen(const TStaticArray<bool, 4>& Sides)
{
	static const FName Names[] = { TEXT("OpenWest"), TEXT("OpenEast"), TEXT("OpenNorth"), TEXT("OpenSouth") };
	Open_ = Sides;
	if (const TObjectPtr<UMaterialInstanceDynamic>* const Sea = Painted.Find(TEXT("Water")); Sea && *Sea)
	{
		for (int32 I = 0; I < 4; I++) (*Sea)->SetScalarParameterValue(Names[I], Open_[I] ? 1.f : 0.f);
	}
}

void AZoomiesTile::Dress()
{
	if (!Photo) return;
	for (const TPair<FName, TObjectPtr<UMaterialInstanceDynamic>>& One : Painted) if (One.Value)
	{
		One.Value->SetTextureParameterValue(TEXT("Photo"), Photo);
		One.Value->SetScalarParameterValue(TEXT("HasPhoto"), 1.f);
		if (!Tones) continue;
		One.Value->SetTextureParameterValue(TEXT("Tones"), Tones);
		One.Value->SetScalarParameterValue(TEXT("HasTones"), 1.f);
	}
}

void AZoomiesTile::Paint(UStaticMeshComponent* Component)
{
	static const FName Pictured[] = { TEXT("Ground"), TEXT("RoofFlat"), TEXT("RoofShingle"), TEXT("RoofTile"), TEXT("Paving"), TEXT("Grass"), TEXT("Water") };
	for (const FName& Slot : Pictured)
	{
		const int32 Index = Component->GetMaterialIndex(Slot);
		if (Index == INDEX_NONE) continue;
		TObjectPtr<UMaterialInstanceDynamic>& Own = Painted.FindOrAdd(Slot);
		if (!Own)
		{
			Own = UMaterialInstanceDynamic::Create(Component->GetMaterial(Index), this);
			if (!Own) continue;
			// Streets find their place in the photograph by themselves.
			Own->SetScalarParameterValue(TEXT("Wide"), Place_->Wide * 100.f);
			Own->SetScalarParameterValue(TEXT("Deep"), Place_->High * 100.f);
			if (Photo)
			{
				Own->SetTextureParameterValue(TEXT("Photo"), Photo);
				Own->SetScalarParameterValue(TEXT("HasPhoto"), 1.f);
				if (Tones)
				{
					Own->SetTextureParameterValue(TEXT("Tones"), Tones);
					Own->SetScalarParameterValue(TEXT("HasTones"), 1.f);
				}
			}
		}
		Component->SetMaterial(Index, Own);
	}
	SetOpen(TStaticArray<bool, 4>(Open_));
}

void AZoomiesTile::AskAgain()
{
	for (FBlock& Block : Blocks)
	{
		Block.bAskedMiddle = Block.Windows.IsValid() && !Block.bStaleWindows;
		Block.bAskedFull = false;
	}
}

void AZoomiesTile::PrepareLater(TSharedRef<FPlace> From, const FMeshView& Mesh, int32 Block, int32 Building, ELevel Level, bool bSolid)
{
	FVector3d Pivot = FVector3d::ZeroVector;
	if (Building != INDEX_NONE)
	{
		const FBuilding& One = Place_->Buildings[Building];
		Pivot = FVector3d(One.East, One.North, One.Base);
	}
	const int32 Version = Blocks.IsValidIndex(Block) ? Blocks[Block].Version : 0;
	const bool bLand = !From->Land.empty() && &Mesh == &From->Land[0], bWire = !From->Wires.empty() && &Mesh >= &From->Wires.front() && &Mesh <= &From->Wires.back(), bWater = !From->Water.empty() && &Mesh == &From->Water[0];
	const bool bDrives = !From->Roads.empty() && &Mesh >= &From->Roads.front() && &Mesh <= &From->Roads.back() && Mesh.Id == 1;
	const bool bRoad = !From->Roads.empty() && &Mesh >= &From->Roads.front() && &Mesh <= &From->Roads.back();
	if (bDrives) DrivesFrom = &From.Get();
	// What comes after an improvement or on request is not part of the opening.
	const bool bThing = !From->Things.empty() && &Mesh >= &From->Things.front() && &Mesh <= &From->Things.back();
	const bool bFirst = Level == ELevel::Bare && Version == 0 && From == Street && !bThing && !bWire;
	// What must stand before the fall goes first.
	HomeThreads::Do(bFirst ? EQueuedWorkPriority::Normal : EQueuedWorkPriority::Low, [Gone = Gone, Weak = TWeakObjectPtr<AZoomiesTile>(this), From, &Mesh, Block, Building, Level, bSolid, Pivot, Version, bLand, bFirst, bWire, bWater, bDrives, bRoad]
	{
		if (*Gone) return;
		const TSharedRef<FPrepared> Ready = MakeShared<FPrepared>();
		Ready->From = From;
		Ready->Made = PlaceMeshes::Prepare({ &Mesh }, bSolid, Pivot);
		Ready->Block = Block;
		Ready->Building = Building;
		Ready->Level = Level;
		Ready->bSolid = bSolid;
		Ready->Version = Version;
		Ready->bLand = bLand;
		if (bLand && Mesh.Colour)
		{
			constexpr int32 Cells = PavedCells;
			TArray<uint32> Sum, Many;
			Sum.SetNumZeroed(Cells * Cells);
			Many.SetNumZeroed(Cells * Cells);
			for (uint32 I = 0; I < Mesh.Corners; I++)
			{
				const float* const P = Mesh.Position + I * 3;
				const int32 X = FMath::Clamp(FMath::FloorToInt32((P[0] / From->Wide + .5) * Cells), 0, Cells - 1), Y = FMath::Clamp(FMath::FloorToInt32((.5 - P[1] / From->High) * Cells), 0, Cells - 1);
				Sum[Y * Cells + X] += Mesh.Colour[I * 4 + 3];
				Many[Y * Cells + X]++;
			}
			Ready->Paved.SetNumUninitialized(Cells * Cells);
			for (int32 I = 0; I < Cells * Cells; I++) Ready->Paved[I] = static_cast<uint8>(Sum[I] / FMath::Max(Many[I], 1u));
		}
		Ready->bFirst = bFirst;
		Ready->bWire = bWire;
		Ready->bWater = bWater;
		Ready->bDrives = bDrives;
		// A street lies flat unless it runs over a bridge.
		Ready->bFlat = bRoad;
		for (uint32 I = 0; I < Mesh.Corners && Ready->bFlat; I++)
		{
			const float* const P = Mesh.Position + I * 3;
			if (P[2] - From->GroundAt(P[0], P[1]) > 4.5f) Ready->bFlat = false;
		}
		AsyncTask(ENamedThreads::GameThread, [Weak, Ready]
		{
			if (AZoomiesTile* const Self = Weak.Get()) Self->Waiting.Enqueue(Ready);
		});
	});
}

/** Meshes of a level that he has left far behind go, and are asked for again when he comes back. */
void AZoomiesTile::Forget(FBlock& Block)
{
	if (Block.Wanted == ELevel::Bare && Block.Windows.IsValid())
	{
		Drop(Block.Windows);
		Block.bAskedMiddle = false;
	}
	if (Block.Wanted == ELevel::Full || Block.bPinned || !Block.bAskedFull) return;
	// Not while some are on their way.
	for (const int32 Building : Block.Buildings) if (const FNear* const One = Near.Find(Building); One && One->bComing) return;
	for (const int32 Building : Block.Buildings)
	{
		FNear* const One = Near.Find(Building);
		if (!One) continue;
		Drop(One->Component);
		Near.Remove(Building);
	}
	Block.bAskedFull = false;
}

void AZoomiesTile::Grow(const FVector& Player, const FZoomiesKinds& Kinds)
{
	// Without the photograph it would not have the colour of its lawn.
	if (!Place_ || !Photo || PhotoSize <= 2048 || Kinds.Grass.Num() != FZoomiesLawn::Forms) return;
	Lawn.Grow(*this, *Place_, GetActorTransform().InverseTransformPosition(Player), Kinds.Grass, [this](UStaticMeshComponent* Component) { Paint(Component); });
}

void AZoomiesTile::Work(double Until, const FZoomiesKinds& Kinds)
{
	TSharedPtr<FPrepared> Ready;
	while (FPlatformTime::Seconds() < Until && Waiting.Dequeue(Ready)) Show(Ready.ToSharedRef());
	if (Street && !Kinds.Cars.IsEmpty() && FPlatformTime::Seconds() < Until) ParkNext(Kinds);
	if (Seeds && Kinds.Trees.Num() == TreeKindCount && FPlatformTime::Seconds() < Until) PlantNext(Kinds.Trees);
	// Everything of the first file stands, so only its lists are still needed.
	if (Place_ && !bThin && !Street && Left == 0 && FPlatformTime::Seconds() < Until)
	{
		const TSharedRef<FPlace> Thin = MakeShared<FPlace>();
		if (ReadPlace(WithoutMeshes(*Place_->File), *Thin)) Place_ = Thin;
		bThin = true;
	}
	if (!Hardening.IsEmpty() && Kinds.Trees.Num() == TreeKindCount && FPlatformTime::Seconds() < Until) Harden(Kinds.Trees[0]);
}

bool AZoomiesTile::IsClearing(const FVector2D& Spot, bool bLow) const
{
	// In metres. The camera is 5 behind him, and a shrub only has to be out of his way.
	const double Free = bLow ? 4.0 : 9.0;
	return Clearings.ContainsByPredicate([&Spot, Free](const FVector2D& One) { return FVector2D::DistSquared(One, Spot) < Free * Free; });
}

void AZoomiesTile::KeepClear(const FVector2D& Spot)
{
	if (!Place_ || FMath::Abs(Spot.X) > .51 || FMath::Abs(Spot.Y) > .51) return;
	Clearings.Add(FVector2D(Spot.X * Place_->Wide, -Spot.Y * Place_->High));
	for (const FGrove& Grove : Groves) for (const uint64 Key : Grove.Keys)
	{
		const FVector At = Trees.FindChecked(Key).GetLocation() / 100.0;
		if (!Felled.Contains(Key) && IsClearing(FVector2D(At.X, -At.Y), IsLow(Grove.Kind))) SetTargetHidden(Key, true);
	}
}

void AZoomiesTile::Plant(TSharedRef<FPlace> InTrees)
{
	for (const FGrove& Grove : Growing) if (Grove.Component.IsValid()) Grove.Component->DestroyComponent();
	Growing.Reset();
	Saplings.Reset();
	Seeds = InTrees;
	NextKind = 0;
}

FTransform AZoomiesTile::Shown(uint64 Key, bool bAway) const
{
	const FTransform Where = StandingToTile(Key);
	// Taking an instance out would give the others new numbers.
	return bAway ? FTransform(FQuat::Identity, Where.GetLocation() - FVector(0.0, 0.0, 50000.0), FVector(.01)) : Where;
}

void AZoomiesTile::Move(UInstancedStaticMeshComponent* Component, int32 Index, uint64 Key, bool bAway) const
{
	if (Component) Component->UpdateInstanceTransform(Index, Shown(Key, bAway), false, true, true);
}

void AZoomiesTile::Harden(UStaticMesh* AnyTree)
{
	const FZoomiesWork Doing(TEXT("homes: solid"));
	const int32 Index = Hardening[0];
	Hardening.RemoveAt(0);
	if (!Thickets.IsValidIndex(Index) || !AnyTree) return;
	FThicket& One = Thickets[Index];
	if (!One.bWanted)
	{
		if (UInstancedStaticMeshComponent* const Old = One.Trunks.Get())
		{
			RemoveInstanceComponent(Old);
			Old->DestroyComponent();
		}
		One.Trunks.Reset();
		return;
	}
	if (One.Trunks.IsValid()) return;
	TArray<FTransform> Places;
	for (const uint64 Key : One.Keys) Places.Add(Shown(Key, Felled.Contains(Key)));
	// All kinds have the same trunk, so any of them will do. It is only there to be hit, the trees themselves are drawn by their groves.
	UInstancedStaticMeshComponent* const Trunks = NewObject<UInstancedStaticMeshComponent>(this, NAME_None, RF_Transient);
	Trunks->SetMobility(EComponentMobility::Movable);
	Trunks->SetStaticMesh(AnyTree);
	Trunks->SetupAttachment(RootComponent);
	Trunks->SetCollisionProfileName(TEXT("BlockAll"));
	Trunks->SetGenerateOverlapEvents(false);
	Trunks->SetVisibility(false);
	Trunks->SetCastShadow(false);
	Trunks->ComponentTags.Add(UZoomiesBreakableComponent::Tag);
	Trunks->ComponentTags.Add(FName(TreeTag));
	Trunks->AddInstances(Places, false, false);
	Trunks->RegisterComponent();
	AddInstanceComponent(Trunks);
	One.Trunks = Trunks;
}

UHierarchicalInstancedStaticMeshComponent* AZoomiesTile::Copies(UStaticMesh* Mesh, const TArray<FTransform>& Places, const TArray<FVector3f>& Numbers, const TCHAR* Tag)
{
	UHierarchicalInstancedStaticMeshComponent* const Component = NewObject<UHierarchicalInstancedStaticMeshComponent>(this, NAME_None, RF_Transient);
	Component->SetMobility(EComponentMobility::Movable);
	Component->SetStaticMesh(Mesh);
	Component->SetupAttachment(RootComponent);
	Component->SetCollisionProfileName(TEXT("BlockAll"));
	Component->SetCollisionEnabled(ECollisionEnabled::NoCollision);
	Component->SetGenerateOverlapEvents(false);
	Component->SetVisibility(false);
	Component->NumCustomDataFloats = 3;
	if (Tag)
	{
		Component->ComponentTags.Add(UZoomiesBreakableComponent::Tag);
		Component->ComponentTags.Add(FName(Tag));
	}
	Component->RegisterComponent();
	AddInstanceComponent(Component);
	Component->AddInstances(Places, false, false);
	for (int32 I = 0; I < Numbers.Num(); I++) Component->SetCustomData(I, MakeArrayView(&Numbers[I].X, 3), false);
	Component->MarkRenderStateDirty();
	return Component;
}

void AZoomiesTile::ParkNext(const FZoomiesKinds& Kinds)
{
	const FZoomiesWork Doing(TEXT("homes: cars"));
	const bool bCar = NextThing >= Kinds.Props.Num();
	const int32 Kind = bCar ? NextThing - Kinds.Props.Num() : NextThing;
	NextThing++;
	const FNumbers& From = bCar ? Street->Cars : Street->Props;
	FGrove Lot;
	Lot.Kind = Kind;
	TArray<FTransform> Places;
	TArray<FVector3f> Paints;
	for (size_t I = 0; I + 7 <= From.Count; I += 7)
	{
		const float* const T = From.Data + I;
		if (static_cast<int32>(T[0]) != Kind || !FMath::IsFinite(T[1] + T[2] + T[3] + T[4] + T[6])) continue;
		// Headings turn from east to north, which is the other way round here.
		const FRotator Way(bCar ? FMath::RadiansToDegrees(T[6]) : 0.f, FMath::RadiansToDegrees(-T[4]), 0.f);
		const FTransform Where(Way, FVector(T[1] * 100.0, T[2] * -100.0, T[3] * 100.0));
		if (bCar)
		{
			const uint32 Cell = HashCombine(GetTypeHash(FMath::RoundToInt32(T[1] * 2.f)), GetTypeHash(FMath::RoundToInt32(T[2] * 2.f)));
			// Even, where the keys of trees are odd.
			const uint64 Key = static_cast<uint64>(HashCombine(GetTypeHash(Place_->X), GetTypeHash(Place_->Y))) << 32 | (Cell & ~3u) | 2ull;
			if (NewParked.Contains(Key)) continue;
			NewParked.Add(Key, Where);
			Lot.Keys.Add(Key);
		}
		const uint32 Paint = static_cast<uint32>(T[5]);
		Places.Add(Where);
		Paints.Emplace((Paint >> 16 & 255) / 255.f, (Paint >> 8 & 255) / 255.f, (Paint & 255) / 255.f);
	}
	UStaticMesh* const Mesh = bCar ? Kinds.Cars[Kind] : Kinds.Props[Kind];
	if (Places.IsEmpty() || !Mesh) for (const uint64 Key : Lot.Keys) NewParked.Remove(Key);
	else
	{
		UHierarchicalInstancedStaticMeshComponent* const Component = Copies(Mesh, Places, Paints, bCar ? CarTag : nullptr);
		const int32 Far = FMath::RoundToInt32((bCar ? CarReach : Kinds.PropReach.IsValidIndex(Kind) ? Kinds.PropReach[Kind] : 300.f) * 100.f);
		Component->SetCullDistances(Far, Far);
		if (bCar)
		{
			Lot.Component = Component;
			NewFleet.Add(MoveTemp(Lot));
		}
		else NewFurniture.Add(Component);
	}
	if (NextThing >= Kinds.Props.Num() + Kinds.Cars.Num()) Swap();
}

void AZoomiesTile::Swap()
{
	UZoomiesBreakEvents* const Events = Listeners();
	TArray<uint64> Keys;
	Parked.GenerateKeyArray(Keys);
	if (Events && !Keys.IsEmpty()) Events->TargetsUnloaded(Keys);
	const auto Clear = [this](UHierarchicalInstancedStaticMeshComponent* Old)
	{
		if (!Old) return;
		RemoveInstanceComponent(Old);
		Old->DestroyComponent();
	};
	for (const FGrove& Old : Fleet) Clear(Old.Component.Get());
	for (const TWeakObjectPtr<UHierarchicalInstancedStaticMeshComponent>& Old : Furniture) Clear(Old.Get());
	Fleet = MoveTemp(NewFleet);
	Furniture = MoveTemp(NewFurniture);
	Parked = MoveTemp(NewParked);
	NewFleet.Reset();
	NewFurniture.Reset();
	NewParked.Reset();
	const auto Stand = [](UHierarchicalInstancedStaticMeshComponent* One)
	{
		if (!One) return;
		const UStaticMesh* const Mesh = One->GetStaticMesh();
		if (Mesh && Mesh->GetBodySetup() && Mesh->GetBodySetup()->AggGeom.GetElementCount()) One->SetCollisionEnabled(ECollisionEnabled::QueryAndPhysics);
		One->SetVisibility(true);
	};
	for (const FGrove& One : Fleet) Stand(One.Component.Get());
	for (const TWeakObjectPtr<UHierarchicalInstancedStaticMeshComponent>& One : Furniture) Stand(One.Get());
	Parked.GenerateKeyArray(Keys);
	if (Events && !Keys.IsEmpty()) Events->TargetsLoaded(this, Keys);
	Street.Reset();
}

void AZoomiesTile::Refurnish(TSharedRef<FPlace> From)
{
	// Some of an earlier list may have been put up already, out of sight.
	for (const FGrove& One : NewFleet) if (UHierarchicalInstancedStaticMeshComponent* const Old = One.Component.Get()) RemoveInstanceComponent(Old), Old->DestroyComponent();
	for (const TWeakObjectPtr<UHierarchicalInstancedStaticMeshComponent>& One : NewFurniture) if (One.IsValid()) RemoveInstanceComponent(One.Get()), One->DestroyComponent();
	NewFleet.Reset();
	NewFurniture.Reset();
	NewParked.Reset();
	NextThing = 0;
	Street = From;
}

void AZoomiesTile::PlantNext(const TArray<UStaticMesh*>& TreeKinds)
{
	const FZoomiesWork Doing(TEXT("homes: trees"));
	const FNumbers& From = Seeds->Trees;
	const int32 Kind = NextKind++;
	FGrove Grove;
	Grove.Kind = Kind;
	TArray<FTransform> Places;
	TArray<FVector3f> Hues;
	for (size_t I = 0; I + 8 <= From.Count; I += 8)
	{
		const float* const T = From.Data + I;
		if (static_cast<int32>(T[4]) != Kind || !FMath::IsFinite(T[0] + T[1] + T[2] + T[3] + T[5]) || T[3] <= 0.f) continue;
		if (IsClearing(FVector2D(T[0], T[1]), IsLow(Kind))) continue;
		const uint32 Cell = HashCombine(GetTypeHash(FMath::RoundToInt32(T[0] * 2.f)), GetTypeHash(FMath::RoundToInt32(T[1] * 2.f)));
		const uint64 Key = static_cast<uint64>(HashCombine(GetTypeHash(Place_->X), GetTypeHash(Place_->Y))) << 32 | Cell | 1ull;
		if (Saplings.Contains(Key)) continue;
		// Neighbours of one kind differ in girth.
		const double Tall = T[3], Wide = Tall * (.86 + .30 * FMath::Frac(T[5] * 11.3f));
		const FTransform Where(FQuat(FVector::ZAxisVector, T[5] * UE_DOUBLE_TWO_PI), FVector(T[0] * 100.0, T[1] * -100.0, T[2] * 100.0 - 5.0), FVector(Wide, Wide, Tall));
		Saplings.Add(Key, Where);
		Grove.Keys.Add(Key);
		Places.Add(Where);
		Hues.Emplace(T[6], T[7], T[5]);
	}
	if (!Places.IsEmpty() && TreeKinds[Kind])
	{
		Grove.Component = Copies(TreeKinds[Kind], Places, Hues, nullptr);
		Growing.Add(MoveTemp(Grove));
	}
	if (NextKind < TreeKindCount) return;

	UZoomiesBreakEvents* const Events = Listeners();
	TArray<uint64> Keys;
	Trees.GenerateKeyArray(Keys);
	if (Events && !Keys.IsEmpty()) Events->TargetsUnloaded(Keys);
	for (const FGrove& Old : Groves)
	{
		if (!Old.Component.IsValid()) continue;
		RemoveInstanceComponent(Old.Component.Get());
		Old.Component->DestroyComponent();
	}
	Groves = MoveTemp(Growing);
	Growing.Reset();
	Trees = MoveTemp(Saplings);
	Saplings.Reset();
	Seeds.Reset();
	// The trunks of the old ones go at once, and those nearby come back with the next look round.
	for (const FThicket& Old : Thickets)
	{
		if (!Old.Trunks.IsValid()) continue;
		RemoveInstanceComponent(Old.Trunks.Get());
		Old.Trunks->DestroyComponent();
	}
	Hardening.Reset();
	Thickets.Reset();
	Thickets.SetNum(Across * Across);
	for (const FGrove& New : Groves)
	{
		for (int32 I = 0; I < New.Keys.Num(); I++)
		{
			const uint64 Key = New.Keys[I];
			if (Felled.Contains(Key)) Move(New.Component.Get(), I, Key, true);
			if (IsLow(New.Kind)) continue;
			const FVector Spot = Trees.FindChecked(Key).GetLocation() / 100.0;
			const int32 Column = FMath::Clamp(FMath::FloorToInt32((Spot.X / Place_->Wide + .5) * Across), 0, Across - 1), Row = FMath::Clamp(FMath::FloorToInt32((.5 - Spot.Y / Place_->High) * Across), 0, Across - 1);
			Thickets[Row * Across + Column].Keys.Add(Key);
		}
		New.Component->SetVisibility(true);
	}
	Trees.GenerateKeyArray(Keys);
	if (Events && !Keys.IsEmpty()) Events->TargetsLoaded(this, Keys);
}

UStaticMeshComponent* AZoomiesTile::Show(const TSharedRef<FPrepared>& Ready)
{
	const FZoomiesWork Doing(TEXT("homes: mesh"));
	if (Ready->bFirst && --Left == 0) Built = FPlatformTime::Seconds();
	if (Blocks.IsValidIndex(Ready->Block) && Blocks[Ready->Block].Version != Ready->Version) return nullptr;
	if (Ready->bDrives && Ready->From.Get() != DrivesFrom) return nullptr;
	UStaticMesh* const Mesh = PlaceMeshes::Finish(this, *Ready->Made);
	if (!Mesh) return nullptr;
	PlaceMeshes::Lighten(Mesh);
	UStaticMeshComponent* const Component = NewObject<UStaticMeshComponent>(this, NAME_None, RF_Transient);
	Component->SetMobility(EComponentMobility::Movable);
	Component->SetStaticMesh(Mesh);
	Paint(Component);
	Component->SetupAttachment(RootComponent);
	Component->SetCollisionProfileName(Ready->bSolid ? FName(TEXT("BlockAll")) : FName(TEXT("NoCollision")));
	Component->SetGenerateOverlapEvents(false);
	if (Ready->Building != INDEX_NONE)
	{
		const FBuilding& One = Place_->Buildings[Ready->Building];
		const float Middle[] = { One.East, One.North, One.Base };
		Component->SetRelativeLocation(FVector(PlaceMeshes::ToUnreal(Middle)));
		Component->ComponentTags.Add(UZoomiesBreakableComponent::Tag);
		Component->ComponentTags.Add(FName(IsHome(One.Kind) ? HomeTag : LargeTag));
	}
	// Open ground and streets would shade themselves: fine scales all over a sunlit slope.
	Component->bCastContactShadow = !Ready->bLand && !Ready->bFlat;
	Component->SetVisibility(false);
	Component->SetCollisionEnabled(ECollisionEnabled::NoCollision);
	Component->RegisterComponent();
	AddInstanceComponent(Component);

	if (Ready->Building != INDEX_NONE)
	{
		if (FNear* const One = Near.Find(Ready->Building))
		{
			Drop(One->Component);
			One->Component = Component;
			One->bComing = false;
		}
		ByComponent.Add(Component, Ready->Building);
	}
	if (Blocks.IsValidIndex(Ready->Block))
	{
		FBlock& Block = Blocks[Ready->Block];
		if (Ready->Level == ELevel::Bare)
		{
			Drop(Block.Bare);
			Block.Bare = Component;
		}
		if (Ready->Level == ELevel::Middle)
		{
			Drop(Block.Windows);
			Block.Windows = Component;
			Block.bStaleWindows = false;
		}
		Choose(Block);
	}
	else
	{
		Component->SetVisibility(true);
		if (Ready->bSolid) Component->SetCollisionEnabled(ECollisionEnabled::QueryAndPhysics);
		if (Ready->bWire)
		{
			Component->SetCastShadow(false);
			Component->SetCullDistance(WireReach * 100.f);
		}
		if (Ready->bWater)
		{
			// The first for the laser, the second for the flight.
			Component->ComponentTags.Add(TEXT("ZoomiesWater"));
			Component->ComponentTags.Add(TEXT("Water"));
			Component->SetCastShadow(false);
		}
		// Slabs a hand high would only draw a dotted band of shade along every walk and curb.
		if (Ready->bFlat) Component->SetCastShadow(false);
		if (Ready->bDrives)
		{
			Drop(Drives);
			Drives = Component;
		}
		if (Ready->bLand)
		{
			Land = Component;
			Paved = MoveTemp(Ready->Paved);
			Dress();
		}
	}
	return Component;
}

bool AZoomiesTile::IsGrass(const FVector& Where) const
{
	if (!Place_) return false;
	if (Lawn.IsSown()) return Lawn.IsGrass(GetActorTransform().InverseTransformPosition(Where), *Place_);
	const UStaticMeshComponent* const Bare = Land.Get();
	FHitResult Hit;
	const FCollisionQueryParams Exact(SCENE_QUERY_STAT(ZoomiesIsGrass), true);
	return Bare && ActorLineTraceSingle(Hit, Where + FVector(0.0, 0.0, 100.0), Where - FVector(0.0, 0.0, 150.0), ECC_Visibility, Exact) && Hit.GetComponent() == Bare;
}

bool AZoomiesTile::FindGround(const FVector& Where, FZoomiesGroundFacts& Out) const
{
	if (!Place_) return false;
	const FVector Local = GetActorTransform().InverseTransformPosition(Where) / 100.0;
	const double U = Local.X / Place_->Wide + .5, V = Local.Y / Place_->High + .5;
	if (U < 0.0 || V < 0.0 || U >= 1.0 || V >= 1.0) return false;
	FHitResult Hit;
	const FCollisionQueryParams Exact(SCENE_QUERY_STAT(ZoomiesFindGround), true);
	const FVector Up = GetActorUpVector() * 100.0;
	if (!ActorLineTraceSingle(Hit, Where + Up * 1.5, Where - Up * 1.5, ECC_Visibility, Exact)) return false;
	const UPrimitiveComponent* const Component = Hit.GetComponent();
	// Streets are solid parts of their own, and so are homes: those belong to a block or are known by their building.
	const bool bBuilding = ByComponent.Contains(Component) || Blocks.ContainsByPredicate([Component](const FBlock& One) { return One.Bare.Get() == Component || One.Windows.Get() == Component; });
	if (Colours.Num() == ColourCells * ColourCells)
	{
		// Around him, or the shadow of one tree would count as the colour of the place. A roof is small.
		const int32 X = FMath::FloorToInt32(U * ColourCells), Y = FMath::FloorToInt32(V * ColourCells);
		const int32 Far = bBuilding ? 0 : 2;
		FLinearColor Sum(0, 0, 0, 0);
		for (int32 J = -Far; J <= Far; J++) for (int32 I = -Far; I <= Far; I++) Sum += FLinearColor(Colours[FMath::Clamp(Y + J, 0, ColourCells - 1) * ColourCells + FMath::Clamp(X + I, 0, ColourCells - 1)]);
		Out.Colour = Sum / float((Far * 2 + 1) * (Far * 2 + 1));
	}
	if (bBuilding) return false;
	if (Component != Land.Get())
	{
		Out.bPaved = true;
	}
	else
	{
		Out.bGrass = Lawn.IsSown() && Lawn.IsGrass(Local * 100.0, *Place_);
		// The lawn of a park between towers counts as the paved ground of a centre, and only the photograph knows better. Measured as in M_Ground.
		const float G = Out.Colour.G, Lead = G - FMath::Max(Out.Colour.R, FMath::Min(Out.Colour.B, G * .85f));
		const float Green = (FMath::Max(Lead * 16.f, Lead / FMath::Max(G, .02f) * 2.5f) + .25f) * (1.f - FMath::SmoothStep(.26f, .38f, G));
		if (Paved.Num() == PavedCells * PavedCells && !Out.bGrass && Green < .6f) Out.bPaved = Paved[FMath::FloorToInt32(V * PavedCells) * PavedCells + FMath::FloorToInt32(U * PavedCells)] > 127;
	}
	Out.Normal = Hit.ImpactNormal;
	return true;
}

/** Shows the best form that is ready. A block changes over only when all of its buildings are there, so that nothing blinks. */
void AZoomiesTile::Choose(FBlock& Block)
{
	bool bFull = Block.Wanted == ELevel::Full || Block.bPinned;
	for (const int32 Building : Block.Buildings)
	{
		if (!bFull) break;
		const FNear* const One = Near.Find(Building);
		bFull = One && One->Component.IsValid();
	}
	const bool bWindows = !bFull && Block.Wanted != ELevel::Bare && Block.Windows.IsValid();
	const auto Set = [](UStaticMeshComponent* Component, bool bDrawn, bool bSolid)
	{
		if (!Component) return;
		if (Component->GetVisibleFlag() != bDrawn) Component->SetVisibility(bDrawn);
		const ECollisionEnabled::Type Solid = bSolid ? ECollisionEnabled::QueryAndPhysics : ECollisionEnabled::NoCollision;
		if (Component->GetCollisionEnabled() != Solid) Component->SetCollisionEnabled(Solid);
	};
	for (const int32 Building : Block.Buildings) if (const FNear* const One = Near.Find(Building)) Set(One->Component.Get(), bFull && !Hidden.Contains(Building), bFull && !Hidden.Contains(Building));
	Set(Block.Windows.Get(), bWindows, false);
	// The bare shape stays solid behind the flat windows.
	Set(Block.Bare.Get(), !bFull && !bWindows, !bFull);
}

void AZoomiesTile::Look(const FVector& Player, TArray<int32>& MiddleBlocks, TArray<FString>& FullKeys)
{
	if (!Place_) return;
	const FVector Local = GetActorTransform().InverseTransformPosition(Player) / 100.0;
	const FVector2D Here(Local.X, -Local.Y);
	const double Up = FMath::Max(0.0, Local.Z - Place_->GroundAt(Here.X, Here.Y));
	TArray<TPair<double, int32>> Order;
	Hardening.Reset();
	for (int32 I = 0; I < Thickets.Num(); I++)
	{
		FThicket& One = Thickets[I];
		if (One.Keys.IsEmpty()) continue;
		const double Away = FMath::Sqrt(FVector2D::DistSquared(Here, Blocks[I].Middle) + Up * Up);
		One.bWanted = Away < TrunksWithin + (One.bWanted ? Slack : 0.0);
		if (One.bWanted != One.Trunks.IsValid()) Order.Emplace(One.bWanted ? Away : 1e6 + Away, I);
	}
	Order.Sort([](const TPair<double, int32>& A, const TPair<double, int32>& B) { return A.Key < B.Key; });
	for (const TPair<double, int32>& One : Order) Hardening.Add(One.Value);
	Order.Reset();
	for (int32 I = 0; I < Blocks.Num(); I++)
	{
		FBlock& Block = Blocks[I];
		if (Block.Buildings.IsEmpty()) continue;
		const double Away = FMath::Sqrt(FVector2D::DistSquared(Here, Block.Middle) + Up * Up);
		const ELevel Before = Block.Wanted;
		// A little further out than in, or a block at the edge would keep changing.
		Block.Wanted = Away < FullWithin + (Before == ELevel::Full ? Slack : 0.0) ? ELevel::Full : Away < MiddleWithin + (Before != ELevel::Bare ? Slack : 0.0) ? ELevel::Middle : ELevel::Bare;
		if (Block.Wanted != Before) Choose(Block);
		// A while later, or a turn at the edge would fetch them again and again.
		if (Block.Wanted != Before) Block.Changed = FPlatformTime::Seconds();
		else if (FPlatformTime::Seconds() - Block.Changed > 20.0) Forget(Block);
		if (Block.Wanted != ELevel::Bare || Block.bPinned) Order.Emplace(Away, I);
	}
	Order.Sort([](const TPair<double, int32>& A, const TPair<double, int32>& B) { return A.Key < B.Key; });
	for (const TPair<double, int32>& One : Order)
	{
		FBlock& Block = Blocks[One.Value];
		if (!Block.bAskedMiddle)
		{
			Block.bAskedMiddle = true;
			MiddleBlocks.Add(One.Value);
		}
		if ((Block.Wanted != ELevel::Full && !Block.bPinned) || Block.bAskedFull) continue;
		Block.bAskedFull = true;
		for (const int32 Building : Block.Buildings)
		{
			const FNear* const Known = Near.Find(Building);
			if (Known && !Known->bStale) continue;
			const uint64 Key = KeyOf(Building);
			FullKeys.Add(FString::Printf(TEXT("%u/%u"), static_cast<uint32>(Key >> 32), static_cast<uint32>(Key)));
		}
	}
}

FTransform AZoomiesTile::BuildingToWorld(int32 Building) const
{
	const FBuilding& One = Place_->Buildings[Building];
	const float Middle[] = { One.East, One.North, One.Base };
	return FTransform(FVector(PlaceMeshes::ToUnreal(Middle))) * GetActorTransform();
}

bool AZoomiesTile::FindTarget(uint64 Key, FZoomiesTarget& Out)
{
	const int32* const Building = ByKey.Find(Key);
	if (!Building)
	{
		const bool bCar = Parked.Contains(Key);
		if (!bCar && !Trees.Contains(Key)) return false;
		const FGrove* const Grove = (bCar ? Fleet : Groves).FindByPredicate([Key](const FGrove& One) { return One.Keys.Contains(Key); });
		if (!Grove || !Grove->Component.IsValid() || (!bCar && IsLow(Grove->Kind))) return false;
		Out.Key = Key;
		Out.Kind = bCar ? EZoomiesKind::Car : EZoomiesKind::Tree;
		Out.Transform = StandingToTile(Key) * GetActorTransform();
		Out.Mesh = Grove->Component->GetStaticMesh();
		for (UMaterialInterface* const Paint : Grove->Component->GetMaterials()) Out.Materials.Add(Paint);
		return true;
	}
	Out.Key = Key;
	Out.Kind = EZoomiesKind::Building;
	Out.Transform = BuildingToWorld(*Building);
	return true;
}

bool AZoomiesTile::FindTarget(const FHitResult& Hit, FZoomiesTarget& Out)
{
	if (!Place_) return false;
	if (const int32* const Building = ByComponent.Find(Hit.GetComponent())) return FindTarget(KeyOf(*Building), Out);
	for (const FThicket& One : Thickets) if (Hit.GetComponent() == One.Trunks.Get()) return One.Keys.IsValidIndex(Hit.Item) && FindTarget(One.Keys[Hit.Item], Out);
	for (const FGrove& Grove : Fleet) if (Hit.GetComponent() == Grove.Component.Get()) return Grove.Keys.IsValidIndex(Hit.Item) && FindTarget(Grove.Keys[Hit.Item], Out);

	// A bare block: whose footprint is the hit in? Its walls are the footprint, so go a little way in.
	const FVector Local = GetActorTransform().InverseTransformPosition(Hit.ImpactPoint - Hit.ImpactNormal * 15.0) / 100.0;
	const FVector2D Here(Local.X, -Local.Y);
	for (const FBlock& Block : Blocks)
	{
		if (Hit.GetComponent() != Block.Bare.Get()) continue;
		int32 Best = INDEX_NONE;
		double Least = TNumericLimits<double>::Max();
		for (const int32 Building : Block.Buildings)
		{
			const FBuilding& One = Place_->Buildings[Building];
			const double Away = FVector2D::Distance(Here, FVector2D(One.East, One.North));
			if (Away > One.Reach + 1.5) continue;
			bool bInside = false;
			for (uint32 L = One.FirstLoop; L < One.FirstLoop + One.Loops; L++)
			{
				const float* const P = Place_->Points.Data + size_t(Place_->Loops[L * 2]) * 2;
				const uint32 Num = Place_->Loops[L * 2 + 1];
				for (uint32 I = 0, J = Num - 1; I < Num; J = I++)
				{
					if ((P[I * 2 + 1] > Here.Y) != (P[J * 2 + 1] > Here.Y) && Here.X < (P[J * 2] - P[I * 2]) * (Here.Y - P[I * 2 + 1]) / (P[J * 2 + 1] - P[I * 2 + 1]) + P[I * 2]) bInside = !bInside;
				}
			}
			// Eaves reach over the wall, so the nearest one will do when none holds the point.
			const double Score = bInside ? Away / 1000.0 : 10.0 + Away;
			if (Score < Least) Least = Score, Best = Building;
		}
		return Best != INDEX_NONE && FindTarget(KeyOf(Best), Out);
	}
	return false;
}

FZoomiesBuildingPtr AZoomiesTile::GetBuilding(uint64 Key)
{
	const int32* const Building = ByKey.Find(Key);
	if (!Building) return nullptr;
	const FBuilding& One = Place_->Buildings[*Building];
	FNear* const Known = Near.Find(*Building);
	// Keeping the block in full brings this building on the next look round.
	Blocks[One.Block].bPinned = true;
	if (!Known || Known->bStale || Known->bComing || !Known->Component.IsValid()) return nullptr;
	if (Known->Skin) return Known->Skin;

	const FMeshView& Mesh = Known->Place->Near[Known->Mesh];
	const TSharedRef<FZoomiesBuilding, ESPMode::ThreadSafe> Skin = MakeShared<FZoomiesBuilding, ESPMode::ThreadSafe>();
	const float Middle[] = { One.East, One.North, One.Base };
	const FVector3f Pivot = PlaceMeshes::ToUnreal(Middle);
	Skin->Positions.Reserve(Mesh.Corners);
	Skin->Normals.Reserve(Mesh.Corners);
	Skin->UVs.Reserve(Mesh.Corners);
	Skin->Colors.Reserve(Mesh.Corners);
	if (Mesh.More) Skin->UV1.Reserve(Mesh.Corners);
	for (uint32 I = 0; I < Mesh.Corners; I++)
	{
		const int8* const N = Mesh.Normal + I * 4;
		const uint8* const C = Mesh.Colour + I * 4;
		Skin->Positions.Add(PlaceMeshes::ToUnreal(Mesh.Position + I * 3) - Pivot);
		Skin->Normals.Add(FVector3f(N[0], -N[1], N[2]).GetSafeNormal());
		Skin->UVs.Add(FVector2f(Mesh.Uv[I * 2], Mesh.Uv[I * 2 + 1]));
		if (Mesh.More) Skin->UV1.Add(FVector2f(Mesh.More[I * 2], Mesh.More[I * 2 + 1]));
		Skin->Colors.Add(FColor(C[0], C[1], C[2], C[3]));
	}
	Skin->Indices.Append(Mesh.Index, Mesh.Indices);
	Skin->TriangleSlots.SetNumZeroed(Mesh.Indices / 3);
	for (const FSection& Section : Mesh.Sections)
	{
		const uint16 Slot = static_cast<uint16>(Skin->Slots.Add(SkinOf(Section.Slot)));
		// Roofs have their colour from this tile's photograph, in ruins as well.
		if (Section.Slot != static_cast<uint32>(ESlot::Paving)) if (const TObjectPtr<UMaterialInstanceDynamic>* const Own = Painted.Find(PlaceMeshes::NameOf(Section.Slot)); Own && *Own) Skin->Slots[Slot].Material = Own->Get();
		for (uint32 I = Section.First / 3; I < (Section.First + Section.Count) / 3; I++) Skin->TriangleSlots[I] = Slot;
	}
	for (uint32 L = One.FirstLoop; L < One.FirstLoop + One.Loops; L++)
	{
		TArray<FVector2f>& Loop = Skin->Footprint.AddDefaulted_GetRef();
		const float* const P = Place_->Points.Data + size_t(Place_->Loops[L * 2]) * 2;
		for (uint32 I = 0; I < Place_->Loops[L * 2 + 1]; I++) Loop.Add(FVector2f((P[I * 2] - One.East) * 100.f, (P[I * 2 + 1] - One.North) * -100.f));
	}
	const float Tall = FMath::Max(One.Eave - One.Floor, 2.4f);
	Skin->BaseHeight = 0.f;
	Skin->EaveHeight = (One.Eave - One.Base) * 100.f;
	Skin->StoreyHeight = Tall / FMath::Max(1.f, FMath::FloorToFloat(Tall / 2.55f + .15f)) * 100.f;
	Known->Skin = Skin;
	return Known->Skin;
}

void AZoomiesTile::SetTargetHidden(uint64 Key, bool bHide)
{
	const int32* const Building = ByKey.Find(Key);
	if (!Building)
	{
		if (!Trees.Contains(Key) && !Parked.Contains(Key)) return;
		if (bHide) Felled.Add(Key);
		else Felled.Remove(Key);
		for (const TArray<FGrove>* const List : { &Groves, &Fleet }) for (const FGrove& Grove : *List)
		{
			const int32 Index = Grove.Keys.IndexOfByKey(Key);
			if (Index != INDEX_NONE) Move(Grove.Component.Get(), Index, Key, bHide);
		}
		for (const FThicket& One : Thickets)
		{
			const int32 Index = One.Trunks.IsValid() ? One.Keys.IndexOfByKey(Key) : INDEX_NONE;
			if (Index != INDEX_NONE) Move(One.Trunks.Get(), Index, Key, bHide);
		}
		return;
	}
	if (bHide) Hidden.Add(*Building);
	else Hidden.Remove(*Building);
	FBlock& Block = Blocks[Place_->Buildings[*Building].Block];
	if (bHide) Block.bPinned = true;
	Choose(Block);
}
