#include "ZoomiesEarth.h"

#include "CollisionQueryParams.h"
#include "Engine/Engine.h"
#include "Engine/World.h"
#include "Interfaces/IPluginManager.h"
#include "Misc/FileHelper.h"
#include "Misc/Paths.h"
#include "ZoomiesCoreLog.h"

namespace
{
	constexpr double FarFromOrigin = 30000.0 * 100.0;
	constexpr double HighEnoughToMove = 3000.0;

	Zoomies::FVec3 Plain(const FVector& V) { return { V.X, V.Y, V.Z }; }
	FVector Unreal(const Zoomies::FVec3& V) { return FVector(V.X, V.Y, V.Z); }
}

UZoomiesEarth* UZoomiesEarth::Get(const UObject* WorldContext)
{
	const UWorld* World = GEngine ? GEngine->GetWorldFromContextObject(WorldContext, EGetWorldErrorMode::ReturnNull) : nullptr;
	return World ? World->GetSubsystem<UZoomiesEarth>() : nullptr;
}

void UZoomiesEarth::Initialize(FSubsystemCollectionBase& Collection)
{
	Super::Initialize(Collection);

	const TSharedPtr<IPlugin> Plugin = IPluginManager::Get().FindPlugin(TEXT("ZoomiesCore"));
	const FString File = Plugin ? FPaths::Combine(Plugin->GetContentDir(), TEXT("Data/egm96-degree.bin")) : FString();
	if (!FFileHelper::LoadFileToArray(Geoid, *File) || Geoid.Num() != static_cast<int32>(Zoomies::GeoidBytes))
	{
		UE_LOG(LogZoomies, Error, TEXT("The sea level table is missing. Heights will be up to 100 m off."));
		Geoid.Empty();
	}
}

void UZoomiesEarth::MoveOrigin(double Lon, double Lat)
{
	const Zoomies::FFrame Old = Frame;
	Frame = Zoomies::FFrame({ Lon, Lat, 0.0 });

	const auto Turned = [&Old, this](const FVector& Axis)
	{
		return Unreal(Frame.DirectionToWorld(Old.DirectionToEcef(Plain(Axis))));
	};
	const FMatrix Turn(Turned(FVector::XAxisVector), Turned(FVector::YAxisVector), Turned(FVector::ZAxisVector), FVector::ZeroVector);
	const FVector Shift = Unreal(Frame.EcefToWorld(Old.WorldToEcef({ 0.0, 0.0, 0.0 })));
	OnOriginMoved.Broadcast(FTransform(FQuat(Turn).GetNormalized(), Shift));
}

bool UZoomiesEarth::KeepOriginNear(const FVector& PlayerPosition)
{
	if (PlayerPosition.SizeSquared2D() < FMath::Square(FarFromOrigin)) return false;

	const Zoomies::FGeo Geo = WorldToGeo(PlayerPosition);
	FHitResult Ground;
	if (Geo.Height < HighEnoughToMove || FindGround(PlayerPosition, Ground, nullptr, HighEnoughToMove)) return false;

	MoveOrigin(Geo.Lon, Geo.Lat);
	return true;
}

FVector UZoomiesEarth::GeoToWorld(double Lon, double Lat, double Height) const
{
	return Unreal(Frame.GeoToWorld({ Lon, Lat, Height }));
}

Zoomies::FGeo UZoomiesEarth::WorldToGeo(const FVector& World) const
{
	return Frame.WorldToGeo(Plain(World));
}

FVector UZoomiesEarth::UpAt(const FVector& World) const
{
	return Unreal(Frame.UpAt(Plain(World)));
}

double UZoomiesEarth::SeaLevelAt(double Lon, double Lat) const
{
	return Geoid.IsEmpty() ? 0.0 : Zoomies::SeaLevel(Geoid.GetData(), Lat, Lon);
}

double UZoomiesEarth::AltitudeAt(const FVector& World) const
{
	const Zoomies::FGeo Geo = WorldToGeo(World);
	return Geo.Height - SeaLevelAt(Geo.Lon, Geo.Lat);
}

FTransform UZoomiesEarth::PlaceToWorld(double Lon, double Lat, double Altitude) const
{
	const Zoomies::FFrame Local({ Lon, Lat, Altitude + SeaLevelAt(Lon, Lat) });
	const auto Axis = [&Local, this](const FVector& Own)
	{
		return Unreal(Frame.DirectionToWorld(Local.DirectionToEcef(Plain(Own))));
	};
	const FMatrix Turn(Axis(FVector::XAxisVector), Axis(FVector::YAxisVector), Axis(FVector::ZAxisVector), FVector::ZeroVector);
	return FTransform(FQuat(Turn).GetNormalized(), Unreal(Frame.GeoToWorld(Local.GetOrigin())));
}

bool UZoomiesEarth::FindGround(const FVector& World, FHitResult& Out, const AActor* Ignore, double ReachMetres) const
{
	const UWorld* Current = GetWorld();
	if (!Current) return false;

	const FVector Up = UpAt(World);
	// Cesium's ground has no simple shapes, so the trace has to look at its triangles.
	FCollisionQueryParams Params(SCENE_QUERY_STAT(ZoomiesGround), /*bTraceComplex=*/true, Ignore);
	return Current->LineTraceSingleByChannel(Out, World + Up * 200.0, World - Up * ReachMetres * 100.0, ECC_Pawn, Params);
}
