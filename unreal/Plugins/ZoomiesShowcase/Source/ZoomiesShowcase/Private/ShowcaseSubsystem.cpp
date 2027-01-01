#include "ShowcaseSubsystem.h"

#include "Engine/World.h"
#include "GameFramework/Pawn.h"
#include "GameFramework/PlayerController.h"
#include "Interfaces/IPluginManager.h"
#include "Misc/CommandLine.h"
#include "ShowcaseArea.h"
#include "ShowcaseLayout.h"
#include "ZoomiesEarth.h"
#include "ZoomiesPace.h"
#include "ZoomiesShowcaseLog.h"
#include "ZoomiesStage.h"

#define LOCTEXT_NAMESPACE "Showcase"

namespace
{
	const FName Id(TEXT("Showcase"));
	const TCHAR* const Piece = TEXT("p_0_0");
	const double LoadWithin = 4000.0, DropBeyond = 9000.0; // metres from the middle

	FString Folder()
	{
		const TSharedPtr<IPlugin> Plugin = IPluginManager::Get().FindPlugin(TEXT("ZoomiesShowcase"));
		return Plugin ? Plugin->GetContentDir() / TEXT("Place") : FString();
	}
}

void UShowcaseSubsystem::OnWorldBeginPlay(UWorld& World)
{
	Super::OnWorldBeginPlay(World);
	if (FParse::Param(FCommandLine::Get(), TEXT("NoShowcase"))) return;
	const TSharedRef<FShowcaseLayout> Read = MakeShared<FShowcaseLayout>();
	// The setup script notes when all models of a piece are made.
	if (!FPaths::FileExists(FPaths::GetPath(Folder()) / TEXT("Models") / Piece / TEXT("whole.txt")) || !Read->Load(Folder() / Piece / TEXT("layout.bin")))
	{
		UE_LOG(LogShowcase, Display, TEXT("No finely built land here, or it isn't made yet."));
		return;
	}
	UZoomiesStage* const Stage = UZoomiesStage::Get(this);
	UZoomiesEarth* const Earth = UZoomiesEarth::Get(this);
	if (!Stage || !Earth) return;
	Layout = Read;

	FZoomiesClaim Claim;
	Claim.Id = Id;
	Claim.Corners = Layout->Corners;
	Claim.bGround = true; // ours reaches a metre and a half beyond these corners, so no crack shows
	Stage->Claim(Claim);

	FZoomiesSpot Spot;
	Spot.Id = Id;
	Spot.Title = LOCTEXT("Title", "Chilesburg, Kentucky");
	Spot.Line = LOCTEXT("Line", "A real suburb, measured house by house. Land by the pond.");
	Spot.Lon = Layout->SpotLon;
	Spot.Lat = Layout->SpotLat;
	Spot.Heading = Layout->Heading;
	Spot.bFeatured = true;
	const FString Picture = Folder() / TEXT("Shared") / TEXT("card.jpg");
	if (FPaths::FileExists(Picture)) Spot.Picture = FPaths::ConvertRelativePathToFull(Picture);
	Stage->AddSpot(Spot);
	if (UZoomiesPace* const Pace = UZoomiesPace::Get(this)) Pace->AddFinished(Id);

	Trip = Stage->OnTrip.AddWeakLambda(this, [this](const FZoomiesSpot& To)
	{
		UZoomiesStage* const Now = UZoomiesStage::Get(this);
		const FZoomiesClaim* const Found = Now->FindClaim(To.Lon, To.Lat);
		const bool bHere = Found && Found->Id == Id;
		Show(bHere);
		bHolding = bHere && Area && !Area->IsReady();
		if (bHolding) Now->Hold(Id);
	});
	Moved = Earth->OnOriginMoved.AddWeakLambda(this, [this](const FTransform&) { if (Area) Area->Place(); });
}

void UShowcaseSubsystem::Deinitialize()
{
	if (UZoomiesStage* const Stage = UZoomiesStage::Get(this)) Stage->OnTrip.Remove(Trip);
	if (UZoomiesEarth* const Earth = UZoomiesEarth::Get(this)) Earth->OnOriginMoved.Remove(Moved);
	Super::Deinitialize();
}

void UShowcaseSubsystem::Show(bool bShow)
{
	if (bShow == (Area != nullptr)) return;
	if (!bShow)
	{
		if (UZoomiesStage* const Stage = UZoomiesStage::Get(this)) Stage->SetStanding(Id, false);
		Area->Destroy();
		Area = nullptr;
		return;
	}
	FActorSpawnParameters How;
	How.ObjectFlags |= RF_Transient;
	Area = GetWorld()->SpawnActor<AShowcaseArea>(How);
	if (Area) Area->Begin(Layout.ToSharedRef(), Folder() / Piece);
}

void UShowcaseSubsystem::Tick(float Seconds)
{
	if (!Layout) return;
	// The globe's own ground stays until ours is there.
	if (UZoomiesStage* const Stage = UZoomiesStage::Get(this); Stage && Area && Area->IsReady()) Stage->SetStanding(Id, true);
	if (bHolding && (!Area || Area->IsReady()))
	{
		bHolding = false;
		if (UZoomiesStage* const Stage = UZoomiesStage::Get(this)) Stage->LetGo(Id);
	}
	Look -= Seconds;
	if (Look > 0.0 || bHolding) return;
	Look = 1.0;
	const UZoomiesEarth* const Earth = UZoomiesEarth::Get(this);
	const UZoomiesStage* const Stage = UZoomiesStage::Get(this);
	const APlayerController* const Player = GetWorld()->GetFirstPlayerController();
	if (!Earth || !Stage || !Player || !Player->GetPawn() || Stage->GetStage() != EZoomiesStage::Free) return;
	const double Away = FVector::Dist(Player->GetPawn()->GetActorLocation(), Earth->PlaceToWorld(Layout->Lon, Layout->Lat, Layout->Altitude).GetLocation()) / 100.0;
	if (Away < LoadWithin) Show(true);
	else if (Away > DropBeyond) Show(false);
}

TStatId UShowcaseSubsystem::GetStatId() const
{
	RETURN_QUICK_DECLARE_CYCLE_STAT(UShowcaseSubsystem, STATGROUP_Tickables);
}

#undef LOCTEXT_NAMESPACE
