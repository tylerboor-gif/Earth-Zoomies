#include "ZoomiesStage.h"

#include "Engine/Engine.h"
#include "Engine/World.h"
#include "ZoomiesCoreLog.h"

bool FZoomiesClaim::Holds(double Lon, double Lat) const
{
	bool bInside = false;
	for (int32 I = 0, J = Corners.Num() - 1; I < Corners.Num(); J = I++)
	{
		const FVector2D& A = Corners[I];
		const FVector2D& B = Corners[J];
		if ((A.Y > Lat) != (B.Y > Lat) && Lon < (B.X - A.X) * (Lat - A.Y) / (B.Y - A.Y) + A.X) bInside = !bInside;
	}
	return bInside;
}

UZoomiesStage* UZoomiesStage::Get(const UObject* WorldContext)
{
	const UWorld* World = GEngine ? GEngine->GetWorldFromContextObject(WorldContext, EGetWorldErrorMode::ReturnNull) : nullptr;
	return World ? World->GetSubsystem<UZoomiesStage>() : nullptr;
}

void UZoomiesStage::Enter(EZoomiesStage New)
{
	if (New == Stage) return;
	const EZoomiesStage Old = Stage;
	Stage = New;
	const TCHAR* const Names[] = { TEXT("space"), TEXT("travel"), TEXT("fall"), TEXT("free") };
	UE_LOG(LogZoomies, Log, TEXT("Stage: %s."), Names[static_cast<int32>(New)]);
	OnStage.Broadcast(Old, New);
}

void UZoomiesStage::AddSpot(const FZoomiesSpot& Spot)
{
	Spots.RemoveAll([&Spot](const FZoomiesSpot& Other) { return !Spot.Id.IsNone() && Other.Id == Spot.Id; });
	Spots.Add(Spot);
	OnSpots.Broadcast();
}

void UZoomiesStage::Go(const FZoomiesSpot& Spot)
{
	Trip = Spot;
	Holds.Empty();
	Progress = 0.0;
	ProgressWords = FText::GetEmpty();
	OnTrip.Broadcast(Trip);
}

void UZoomiesStage::SetProgress(double Done, const FText& Words)
{
	Progress = FMath::Clamp(Done, 0.0, 1.0);
	ProgressWords = Words;
}

void UZoomiesStage::Claim(const FZoomiesClaim& New)
{
	Claims.RemoveAll([&New](const FZoomiesClaim& Other) { return Other.Id == New.Id; });
	Claims.Add(New);
	OnClaims.Broadcast();
}

void UZoomiesStage::Reclaim(const TArray<FZoomiesClaim>& New, const TArray<FName>& Gone)
{
	for (FZoomiesClaim One : New)
	{
		FZoomiesClaim* const Old = Claims.FindByPredicate([&One](const FZoomiesClaim& Other) { return Other.Id == One.Id; });
		if (!Old) { Claims.Add(MoveTemp(One)); continue; }
		One.bStands = Old->bStands;
		*Old = MoveTemp(One);
	}
	Claims.RemoveAll([&Gone](const FZoomiesClaim& One) { return Gone.Contains(One.Id); });
	OnClaims.Broadcast();
}

void UZoomiesStage::SetStanding(FName Id, bool bStands)
{
	FZoomiesClaim* const Claim = Claims.FindByPredicate([Id](const FZoomiesClaim& One) { return One.Id == Id; });
	if (!Claim || Claim->bStands == bStands) return;
	Claim->bStands = bStands;
	OnStanding.Broadcast();
}

const FZoomiesClaim* UZoomiesStage::FindClaim(double Lon, double Lat) const
{
	return Claims.FindByPredicate([Lon, Lat](const FZoomiesClaim& One) { return One.Holds(Lon, Lat); });
}
