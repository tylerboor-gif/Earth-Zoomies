#include "ZoomiesScreensLink.h"

#include "GoogleKey.h"
#include "HAL/PlatformProcess.h"
#include "Kismet/KismetSystemLibrary.h"
#include "PlaceSearch.h"
#include "ZoomiesGlobe.h"
#include "ZoomiesInput.h"
#include "ZoomiesMusic.h"
#include "ZoomiesPace.h"
#include "ZoomiesPlayer.h"
#include "ZoomiesPortals.h"
#include "ZoomiesQuest.h"
#include "ZoomiesReport.h"
#include "ZoomiesSettings.h"
#include "ZoomiesStage.h"
#include "ZoomiesTrip.h"

#define LOCTEXT_NAMESPACE "ZoomiesScreensLink"

namespace
{
	const TCHAR* const WonderId = TEXT("Wonder");

	FZoomiesScreenSpot ToScreen(const FZoomiesSpot& Spot)
	{
		FZoomiesScreenSpot Result;
		Result.Name = Spot.Title;
		Result.Line = Spot.Line;
		Result.Lat = Spot.Lat;
		Result.Lon = Spot.Lon;
		Result.Picture = Spot.Picture;
		Result.Id = Spot.Id;
		return Result;
	}

	/** "12 OAK ST, SPRINGFIELD, IL, 62701" as somebody would write it on a screen: "12 Oak St". */
	FString Tidy(const FString& Address)
	{
		FString Name = Address;
		// Two numbers are a place as well, and mean nothing apart.
		int32 Comma;
		if (Name.FindChar(TEXT(','), Comma) && !Name.Left(Comma).TrimStartAndEnd().IsNumeric()) Name.LeftInline(Comma);
		if (Name.Equals(Name.ToUpper(), ESearchCase::CaseSensitive))
		{
			bool bStart = true;
			for (TCHAR& Letter : Name)
			{
				if (!bStart) Letter = FChar::ToLower(Letter);
				bStart = !FChar::IsAlnum(Letter) && Letter != TEXT('\'');
			}
		}
		return Name;
	}
}

FText ZoomiesKeyName(const FKey& Key)
{
	if (Key == EKeys::LeftShift || Key == EKeys::RightShift) return LOCTEXT("Shift", "Shift");
	if (Key == EKeys::LeftControl || Key == EKeys::RightControl) return LOCTEXT("Control", "Control");
	if (Key == EKeys::LeftAlt || Key == EKeys::RightAlt) return LOCTEXT("Option", "Option");
	if (Key == EKeys::LeftCommand || Key == EKeys::RightCommand) return LOCTEXT("Command", "Command");
	if (Key == EKeys::SpaceBar) return LOCTEXT("Space", "Space");
	if (Key == EKeys::Escape) return LOCTEXT("Esc", "Esc");
	if (Key == EKeys::Mouse2D) return LOCTEXT("Mouse", "Mouse");
	if (Key == EKeys::LeftMouseButton) return LOCTEXT("LeftClick", "Left click");
	if (Key == EKeys::RightMouseButton) return LOCTEXT("RightClick", "Right click");
	if (Key == EKeys::MiddleMouseButton) return LOCTEXT("MiddleClick", "Middle click");
	// The short name, "[" and not "Left Bracket".
	return Key.GetDisplayName(false);
}

FZoomiesScreensLink::FZoomiesScreensLink(AZoomiesPlayer& InPlayer) : Player(&InPlayer), bHasKey(!GoogleKey::Load().IsEmpty()) {}

UZoomiesSettings* FZoomiesScreensLink::Settings() const { return UZoomiesSettings::Get(Player.Get()); }
UZoomiesInput* FZoomiesScreensLink::Input() const { return UZoomiesInput::Get(Player.Get()); }
UZoomiesStage* FZoomiesScreensLink::Stage() const { return UZoomiesStage::Get(Player.Get()); }

// ---- Places

TArray<FZoomiesScreenSpot> FZoomiesScreensLink::GetSpots()
{
	TArray<FZoomiesScreenSpot> Result;
	for (const FPlace& Place : PlaceSearch::Favourites())
	{
		FZoomiesScreenSpot& Spot = Result.AddDefaulted_GetRef();
		Spot.Name = FText::FromString(Place.Name);
		Spot.Lat = Place.Lat;
		Spot.Lon = Place.Lon;
	}
	if (const UZoomiesStage* Now = Stage())
	{
		for (const FZoomiesSpot& Spot : Now->GetSpots()) if (!Spot.bFeatured) Result.Add(ToScreen(Spot));
	}
	if (const UZoomiesPortals* Portals = UZoomiesPortals::Get(Player.Get()))
	{
		const TArray<FZoomiesVisit> Visits = Portals->GetVisits();
		for (int32 Index = 0; Index < Visits.Num(); ++Index)
		{
			FZoomiesScreenSpot& Spot = Result.AddDefaulted_GetRef();
			Spot.Name = Visits[Index].Title;
			Spot.Lat = Visits[Index].Lat;
			Spot.Lon = Visits[Index].Lon;
			Spot.Id = FName(WonderId, Index + 1);
		}
	}
	return Result;
}

TOptional<FZoomiesScreenSpot> FZoomiesScreensLink::GetFeatured()
{
	const UZoomiesStage* Now = Stage();
	const FZoomiesSpot* Spot = Now ? Now->GetSpots().FindByPredicate([](const FZoomiesSpot& One) { return One.bFeatured; }) : nullptr;
	return Spot ? ToScreen(*Spot) : TOptional<FZoomiesScreenSpot>();
}

void FZoomiesScreensLink::Find(const FString& Words, TFunction<void(TOptional<FZoomiesScreenSpot>, const FText&)> Done)
{
	PlaceSearch::Find(Words, [Done](TOptional<FPlace> Place, const FString& Why)
	{
		if (!Place)
		{
			Done({}, FText::FromString(Why));
			return;
		}
		FZoomiesScreenSpot Spot;
		Spot.Name = FText::FromString(Tidy(Place->Name));
		Spot.Lat = Place->Lat;
		Spot.Lon = Place->Lon;
		Done(Spot, FText::GetEmpty());
	});
}

void FZoomiesScreensLink::Go(const FZoomiesScreenSpot& Spot)
{
	UZoomiesStage* Now = Stage();
	if (!Now) return;
	if (Spot.Id.GetPlainNameString() == WonderId)
	{
		Player->VisitWonder(Spot.Id.GetNumber() - 1);
		return;
	}
	// The part that added a spot knows more about it than the screen does.
	const FZoomiesSpot* Known = Spot.Id.IsNone() ? nullptr : Now->GetSpots().FindByPredicate([&Spot](const FZoomiesSpot& One) { return One.Id == Spot.Id; });
	FZoomiesSpot To;
	if (Known) To = *Known;
	else
	{
		To.Title = Spot.Name;
		To.Lat = Spot.Lat;
		To.Lon = Spot.Lon;
	}
	Now->Go(To);
}

FZoomiesTripState FZoomiesScreensLink::GetTrip() const
{
	FZoomiesTripState Result;
	if (const UZoomiesStage* Now = Stage())
	{
		Result.bUnderWay = Now->GetStage() == EZoomiesStage::Travel;
		Result.Progress = Now->GetProgress();
		Result.Place = Now->GetTrip().Title;
		Result.Line = Now->GetWords();
	}
	return Result;
}

FText FZoomiesScreensLink::GetTrouble() const
{
	const AZoomiesGlobe* Earth = Player.IsValid() ? Player->GetTravel()->GetGlobe() : nullptr;
	return Earth ? Earth->GetTrouble() : FText::GetEmpty();
}

FText FZoomiesScreensLink::GetWhere() const
{
	const UZoomiesPortals* Portals = UZoomiesPortals::Get(Player.Get());
	if (Portals && Portals->IsInside()) return FText::GetEmpty();
	return Stage() ? Stage()->GetTrip().Title : FText::GetEmpty();
}

// ---- Settings and keys

TArray<FZoomiesSettingRow> FZoomiesScreensLink::GetSettings()
{
	TArray<FZoomiesSettingRow> Rows;
	UZoomiesSettings* All = Settings();
	if (!All) return Rows;
	const TWeakObjectPtr<UZoomiesSettings> Weak(All);
	FText PictureGroup;
	const AZoomiesGlobe* Earth = Player.IsValid() ? Player->GetTravel()->GetGlobe() : nullptr;
	for (const FZoomiesSetting& Setting : All->GetAll())
	{
		// Without Google's there is nothing to choose.
		if (Setting.Name == TEXT("Buildings") && !(Earth && Earth->HasGoogle())) continue;
		FZoomiesSettingRow& Row = Rows.AddDefaulted_GetRef();
		const FName Name = Setting.Name;
		Row.Group = Setting.Group;
		Row.Title = Setting.Title;
		Row.Help = Setting.Help;
		Row.Kind = Setting.Kind == EZoomiesSettingKind::Slider ? FZoomiesSettingRow::EKind::Slider
			: Setting.Kind == EZoomiesSettingKind::Choice ? FZoomiesSettingRow::EKind::Choice : FZoomiesSettingRow::EKind::Switch;
		Row.Min = Setting.Min;
		Row.Max = Setting.Max;
		Row.Step = Setting.Step;
		Row.Choices = Setting.Choices;
		Row.Get = [Weak, Name] { return Weak.IsValid() ? float(Weak->GetValue(Name)) : 0.0f; };
		Row.Set = [Weak, Name](float Value) { if (Weak.IsValid()) Weak->SetValue(Name, Value); };
		Row.Say = [Written = Setting.Written, Shown = Setting.Shown](float Value) { return FText::Format(Written, FText::AsNumber(FMath::RoundToInt(Value * Shown))); };
		if (!Setting.Needs.IsNone()) Row.Works = [Weak, Needs = Setting.Needs] { return Weak.IsValid() && Weak->IsOn(Needs); };
		if (Name == ZoomiesSettings::Readings) PictureGroup = Setting.Group;
	}

	// ZoomiesPace keeps its own wish.
	TArray<FZoomiesSettingRow> Picture;
	const TWeakObjectPtr<UZoomiesPace> Pace(UZoomiesPace::Get(Player.Get()));
	if (Pace.IsValid())
	{
		FZoomiesSettingRow Look;
		Look.Group = PictureGroup;
		Look.Title = LOCTEXT("Look", "Quality");
		Look.Kind = FZoomiesSettingRow::EKind::Choice;
		Look.Choices = { LOCTEXT("Automatic", "Automatic"), LOCTEXT("Smooth", "Smooth"), LOCTEXT("Balanced", "Balanced"), LOCTEXT("Sharp", "Sharp") };
		Look.HelpNow = [Pace]
		{
			switch (Pace.IsValid() ? Pace->GetWish() : EZoomiesPicture::Automatic)
			{
			case EZoomiesPicture::Smooth: return LOCTEXT("SmoothHelp", "More frames, simpler picture.");
			case EZoomiesPicture::Balanced: return LOCTEXT("BalancedHelp", "Sharp, about 50 frames a second.");
			case EZoomiesPicture::Sharp: return LOCTEXT("SharpHelp", "Every pixel, fewer frames.");
			default: return FText::Format(LOCTEXT("AutomaticHelp", "As good as this Mac keeps smooth. Now: {0}."), Pace.IsValid() ? Pace->GetLook() : FText::GetEmpty());
			}
		};
		Look.Get = [Pace] { return Pace.IsValid() ? float(Pace->GetWish()) : 0.0f; };
		Look.Set = [Pace](float Value) { if (Pace.IsValid()) Pace->SetWish(EZoomiesPicture(FMath::RoundToInt(Value))); };
		Picture.Add(Look);
	}
	const int32 First = Rows.IndexOfByPredicate([&](const FZoomiesSettingRow& Row) { return Row.Group.EqualTo(PictureGroup); });
	Rows.Insert(Picture, First == INDEX_NONE ? Rows.Num() : First);

	const FText Builder = LOCTEXT("Builder", "For whoever builds this game");
	if (Pace.IsValid() && Stage() && Stage()->GetStage() != EZoomiesStage::Space)
	{
		FZoomiesSettingRow& Row = Rows.AddDefaulted_GetRef();
		Row.Group = Builder;
		Row.Title = LOCTEXT("Measure", "Test this Mac");
		Row.Help = LOCTEXT("MeasureHelp", "Tries ten kinds of picture for the flight report. The picture flickers meanwhile.");
		Row.Kind = FZoomiesSettingRow::EKind::Button;
		Row.Say = [Pace](float)
		{
			const float Done = Pace.IsValid() ? Pace->GetMeasured() : -1.0f;
			return Done < 0.0f ? LOCTEXT("MeasureStart", "Start (40 seconds)") : FText::Format(LOCTEXT("Measuring", "Testing, {0}%"), FText::AsNumber(FMath::RoundToInt(Done * 100.0f)));
		};
		Row.Set = [Pace](float) { if (Pace.IsValid() && Pace->GetMeasured() < 0.0f) Pace->Measure(); };
	}
	if (ZoomiesReport::CanShow())
	{
		FZoomiesSettingRow& Row = Rows.AddDefaulted_GetRef();
		Row.Group = Builder;
		Row.Title = LOCTEXT("Report", "Flight report");
		Row.Help = LOCTEXT("ReportHelp", "Makes send-this.txt and shows it in Finder. Takes a few seconds.");
		Row.Kind = FZoomiesSettingRow::EKind::Button;
		Row.Say = [](float) { return LOCTEXT("ReportShow", "Show it"); };
		Row.Set = [](float) { ZoomiesReport::Show(); };
	}
	return Rows;
}

void FZoomiesScreensLink::ResetSettings()
{
	if (Settings()) Settings()->ResetAll();
	if (UZoomiesPace* Pace = UZoomiesPace::Get(Player.Get())) Pace->SetWish(EZoomiesPicture::Automatic);
	if (Player.IsValid()) Player->ForgetHints();
}

TArray<FZoomiesControlRow> FZoomiesScreensLink::GetControls()
{
	TArray<FZoomiesControlRow> Rows;
	UZoomiesInput* All = Input();
	if (!All) return Rows;
	const TWeakObjectPtr<UZoomiesInput> Weak(All);
	const TWeakObjectPtr<UZoomiesSettings> WeakSettings(Settings());
	const auto Find = [Weak](FName Name) { return Weak.IsValid() ? Weak->GetControls().FindByPredicate([Name](const FZoomiesControl& One) { return One.Name == Name; }) : nullptr; };
	for (const FZoomiesControl& Control : All->GetControls())
	{
		FZoomiesControlRow& Row = Rows.AddDefaulted_GetRef();
		const FName Name = Control.Name;
		Row.Group = Control.Group;
		Row.Title = Control.Title;
		Row.Keys = [Find, Name]
		{
			TArray<FText> Names;
			if (const FZoomiesControl* One = Find(Name))
			{
				for (const FKey& Key : One->Keys)
				{
					const FText Said = ZoomiesKeyName(Key);
					if (!Names.ContainsByPredicate([&Said](const FText& Other) { return Other.EqualTo(Said); })) Names.Add(Said);
				}
			}
			if (Names.IsEmpty()) Names.Add(LOCTEXT("NoKey", "No key"));
			return Names;
		};
		if (!Control.bFixed) Row.Change = [Weak, Name](const FKey& Key)
		{
			if (Weak.IsValid() && Weak->Rebind(Name, Key)) return FText::GetEmpty();
			return FText::Format(LOCTEXT("KeyTaken", "{0} can't be used for that."), ZoomiesKeyName(Key));
		};
		if (!Control.Needs.IsNone()) Row.Works = [WeakSettings, Needs = Control.Needs] { return WeakSettings.IsValid() && WeakSettings->IsOn(Needs); };
	}
	return Rows;
}

void FZoomiesScreensLink::ResetControls()
{
	if (Input()) Input()->ResetKeys();
}

TArray<FZoomiesCredit> FZoomiesScreensLink::GetCredits()
{
	const FText Earth = LOCTEXT("CreditEarth", "The Earth");
	const FText Things = LOCTEXT("CreditThings", "Cars and moves");
	const FText Sound = LOCTEXT("CreditSound", "Music and sound");
	const FText Made = LOCTEXT("CreditMade", "Made with");
	TArray<FZoomiesCredit> List =
	{
		{ Earth, LOCTEXT("Osm", "Streets, buildings and water: © OpenStreetMap contributors, under the Open Database License. Map tiles © OpenMapTiles, served by OpenFreeMap."), TEXT("https://www.openstreetmap.org/copyright") },
		{ Earth, LOCTEXT("Eox", "Satellite photos: EOxCloudless by EOX IT Services GmbH (contains modified Copernicus Sentinel data 2025), CC BY-NC-SA 4.0."), TEXT("https://cloudless.eox.at") },
		{ Earth, LOCTEXT("Usgs", "Aerial photos of the United States: USDA and USGS, The National Map."), TEXT("https://www.usgs.gov/programs/national-geospatial-program/national-map") },
		{ Earth, LOCTEXT("PhotosSwiss", "Aerial photos of Switzerland: ©swisstopo."), TEXT("https://www.swisstopo.admin.ch/") },
		{ Earth, LOCTEXT("PhotosFrance", "Aerial photos of France: © IGN France, Licence Ouverte, colors changed."), TEXT("https://geoservices.ign.fr/") },
		{ Earth, LOCTEXT("PhotosSpain", "Aerial photos of Spain: PNOA CC BY 4.0 scne.es, colors changed."), TEXT("https://www.scne.es/") },
		{ Earth, LOCTEXT("PhotosJapan", "Aerial photos of Japan: Geospatial Information Authority of Japan (GSI Tiles), edited."), TEXT("https://maps.gsi.go.jp/development/ichiran.html") },
		{ Earth, LOCTEXT("Winter", "Driveways in winter photos of the states: NC OneMap, KyFromAbove, TNMap, Virginia Geographic Information Network, DC GIS (CC BY 4.0), Delaware FirstMap, NJ Office of GIS, PEMA and PASDA, CT ECO, RIGIS, MassGIS (Bureau of Geographic Information), VCGI, NH GRANIT, Ohio OSIP, IndianaMap."), FString() },
		{ Earth, LOCTEXT("Homes", "Shapes of houses: laser scans of the USGS 3D Elevation Program and NOAA. Stories, brick and age: National Structure Inventory, US Army Corps of Engineers."), TEXT("https://www.usgs.gov/3d-elevation-program") },
		{ Earth, LOCTEXT("Heights", "Heights: Mapterhorn, from the open height models of many countries and Copernicus. Seas: Natural Earth."), TEXT("https://mapterhorn.com/attribution") },
		{ Earth, LOCTEXT("OlderHeights", "Heights in reserve: Mapzen Terrain Tiles (USGS 3DEP, SRTM, GMTED2010, ETOPO1 and others)."), TEXT("https://github.com/tilezen/joerd/blob/master/docs/attribution.md") },
		{ Earth, LOCTEXT("Kentucky", "The test area in Kentucky: aerial photos and laser scan by KyFromAbove, Commonwealth of Kentucky. Buildings and streets: Overture Maps Foundation, © OpenStreetMap contributors."), TEXT("https://kyfromabove.ky.gov") },
		{ Earth, LOCTEXT("Marble", "The Earth on the welcome screen: NASA Blue Marble, from NASA EOSDIS GIBS."), TEXT("https://earthdata.nasa.gov/gibs") },
		{ Earth, LOCTEXT("GoogleCredit", "With a Google Maps key: Google and its data providers, named on the picture while it shows."), FString() },
		{ Things, LOCTEXT("Cars", "Parked cars: Generic passenger car pack by Comrade1280 and the CARLA simulator, both CC BY 4.0, changed for this game."), TEXT("https://creativecommons.org/licenses/by/4.0/") },
		{ Things, LOCTEXT("Moves", "Walking and running start from Carnegie Mellon University's motion capture database, mocap.cs.cmu.edu."), TEXT("http://mocap.cs.cmu.edu") },
	};
	List.Add({ Sound, LOCTEXT("Songs", "Music by Purrple Cat (purrplecat.com), edited, CC BY 4.0."), TEXT("https://purrplecat.com") });
	const UZoomiesMusic* Music = UZoomiesMusic::Get(Player.Get());
	if (Music && !Music->GetCredit().IsEmpty()) List.Add({ Sound, FText::Format(LOCTEXT("Playing", "Playing now. {0}"), Music->GetCredit()), FString() });
	List.Add({ Made, LOCTEXT("Unreal", "Earth Zoomies uses Unreal® Engine. Unreal® is a trademark or registered trademark of Epic Games, Inc. in the United States of America and elsewhere. Unreal® Engine, Copyright 1998 – 2026, Epic Games, Inc. All rights reserved."), FString() });
	List.Add({ Made, LOCTEXT("Cesium", "The globe streams through Cesium for Unreal, Apache License 2.0."), TEXT("https://cesium.com") });
	List.Add({ Made, LOCTEXT("Fonts", "Letters: Barlow Condensed and DM Sans. On shop signs: Inter, Playfair Display, Oswald, Josefin Sans, Lobster and Noto Sans. All under the SIL Open Font License."), TEXT("https://openfontlicense.org") });
	return List;
}

// ---- The quest

TOptional<FZoomiesScreenQuest> FZoomiesScreensLink::GetQuest() const
{
	const UZoomiesQuest* Quest = UZoomiesQuest::Get(Player.Get());
	if (!Quest) return {};
	FZoomiesScreenQuest Page;
	Page.Title = Quest->GetTitle();
	Page.Line = Quest->GetLine();
	Page.Note = Quest->GetNote();
	const EZoomiesQuestState State = Quest->GetState();
	switch (State)
	{
	case EZoomiesQuestState::Waiting: Page.Do = LOCTEXT("QuestBegin", "Show me the rings"); break;
	case EZoomiesQuestState::Away: Page.Do = LOCTEXT("QuestTakeUp", "Take it up"); break;
	case EZoomiesQuestState::Playing: Page.Do = LOCTEXT("QuestGoOn", "Go on"); Page.Other = LOCTEXT("QuestPutAway", "Put it away"); break;
	default: break;
	}
	Page.bCanStartOver = Quest->HasBegun();
	const FText Key = Input() ? Input()->GetKeyText(TEXT("Quest")) : FText::GetEmpty();
	if (State == EZoomiesQuestState::Won) Page.Hint = LOCTEXT("QuestWon", "Playing it again takes nothing away from you.");
	else if (!Key.IsEmpty() && State != EZoomiesQuestState::Missing) Page.Hint = FText::Format(LOCTEXT("QuestKey", "In flight, {0} puts the quest away and takes it up again. Nothing is lost."), Key);
	if (Quest->HasGift())
	{
		Page.Gift = Quest->GetGiftTitle();
		Page.GiftLine = Quest->GetGiftLine();
		Page.bGiftOn = Quest->IsGiftOn();
	}
	return Page;
}

void FZoomiesScreensLink::DoQuest()
{
	if (UZoomiesQuest* Quest = UZoomiesQuest::Get(Player.Get()); Quest && Quest->GetState() != EZoomiesQuestState::Playing) Quest->TakeUp();
	Resume();
}

void FZoomiesScreensLink::DoOtherQuest()
{
	if (UZoomiesQuest* Quest = UZoomiesQuest::Get(Player.Get())) Quest->PutAway();
}

void FZoomiesScreensLink::StartQuestOver()
{
	if (UZoomiesQuest* Quest = UZoomiesQuest::Get(Player.Get())) Quest->StartOver();
	Resume();
}

void FZoomiesScreensLink::SetGiftOn(bool bOn)
{
	if (UZoomiesQuest* Quest = UZoomiesQuest::Get(Player.Get())) Quest->SetGiftOn(bOn);
}

// ---- The rest

FText FZoomiesScreensLink::SaveGoogleKey(const FString& Key)
{
	if (!GoogleKey::LooksRight(Key)) return LOCTEXT("OddKey", "That doesn't look like a Google Maps key. It is one long word of letters, numbers, - and _.");
	if (!GoogleKey::Save(Key)) return LOCTEXT("NotSaved", "The key could not be saved on this Mac.");
	bHasKey = true;
	if (Player.IsValid()) Player->GetTravel()->ReloadGround();
	return FText::GetEmpty();
}

void FZoomiesScreensLink::RemoveGoogleKey()
{
	bHasKey = !GoogleKey::Remove();
	if (Player.IsValid()) Player->GetTravel()->ReloadGround();
}

bool FZoomiesScreensLink::IsMusicOn() const { return Settings() && Settings()->IsOn(ZoomiesSettings::Music); }
void FZoomiesScreensLink::SetMusicOn(bool bOn) { if (Settings()) Settings()->SetValue(ZoomiesSettings::Music, bOn ? 1.0 : 0.0); }
void FZoomiesScreensLink::OpenLink(const FString& Link) { FPlatformProcess::LaunchURL(*Link, nullptr, nullptr); }
void FZoomiesScreensLink::Resume() { if (Player.IsValid()) Player->CloseScreens(); }
void FZoomiesScreensLink::Quit() { if (Player.IsValid()) UKismetSystemLibrary::QuitGame(Player.Get(), Player.Get(), EQuitPreference::Quit, false); }

#undef LOCTEXT_NAMESPACE
