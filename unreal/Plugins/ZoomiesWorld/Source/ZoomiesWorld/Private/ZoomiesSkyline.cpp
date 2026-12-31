#include "ZoomiesSkyline.h"

#include "Components/StaticMeshComponent.h"
#include "Engine/StaticMesh.h"
#include "OnEarth.h"
#include "ZoomiesEarth.h"

AZoomiesSkyline::AZoomiesSkyline()
{
	PrimaryActorTick.bCanEverTick = false;
	SetRootComponent(CreateDefaultSubobject<USceneComponent>(TEXT("Middle")));
	RootComponent->SetMobility(EComponentMobility::Movable);
}

void AZoomiesSkyline::Open(const ZoomiesPlace::FPlace& InPlace, PlaceMeshes::FMade& Made)
{
	Lon = InPlace.Lon;
	Lat = InPlace.Lat;
	Place();
	UStaticMesh* const Mesh = PlaceMeshes::Finish(this, Made);
	if (!Mesh) return;
	UStaticMeshComponent* const Component = NewObject<UStaticMeshComponent>(this, NAME_None, RF_Transient);
	Component->SetMobility(EComponentMobility::Movable);
	Component->SetStaticMesh(Mesh);
	Component->SetupAttachment(RootComponent);
	Component->SetCollisionEnabled(ECollisionEnabled::NoCollision);
	Component->SetGenerateOverlapEvents(false);
	// They are kilometres away, where a shadow costs more than it shows.
	Component->SetCastShadow(false);
	Component->RegisterComponent();
	AddInstanceComponent(Component);
	PlaceMeshes::Lighten(Mesh);
}

void AZoomiesSkyline::Place()
{
	const UZoomiesEarth* const Earth = UZoomiesEarth::Get(this);
	// Heights in the file are metres above the sea.
	if (Earth) SetActorTransform(OnEarth(Earth->PlaceToWorld(Lon, Lat, 0.0), Lat));
}
