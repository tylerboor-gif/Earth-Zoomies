#include "ZoomiesSettings.h"

#include "Engine/Engine.h"
#include "Engine/GameInstance.h"
#include "Engine/World.h"
#include "Misc/ConfigCacheIni.h"
#include "ZoomiesCoreLog.h"

#define LOCTEXT_NAMESPACE "ZoomiesSettings"

namespace
{
	const TCHAR* const Section = TEXT("EarthZoomies.Settings");
	const TCHAR* const SeenSection = TEXT("EarthZoomies.Seen");

	FZoomiesSetting Switch(FName Name, const FText& Group, bool bUsual, const FText& Title, const FText& Help)
	{
		FZoomiesSetting Setting;
		Setting.Name = Name;
		Setting.Group = Group;
		Setting.Title = Title;
		Setting.Help = Help;
		Setting.Usual = bUsual ? 1.0 : 0.0;
		return Setting;
	}

	FZoomiesSetting Slider(FName Name, const FText& Group, double Usual, double Min, double Max, double Step, double Shown, const FText& Written,
		const FText& Title, const FText& Help)
	{
		FZoomiesSetting Setting = Switch(Name, Group, false, Title, Help);
		Setting.Kind = EZoomiesSettingKind::Slider;
		Setting.Usual = Usual;
		Setting.Min = Min;
		Setting.Max = Max;
		Setting.Step = Step;
		Setting.Shown = Shown;
		Setting.Written = Written;
		return Setting;
	}

	FZoomiesSetting Choice(FName Name, const FText& Group, int32 Usual, TArray<FText> Choices, const FText& Title, const FText& Help)
	{
		FZoomiesSetting Setting = Switch(Name, Group, false, Title, Help);
		Setting.Kind = EZoomiesSettingKind::Choice;
		Setting.Usual = Usual;
		Setting.Max = Choices.Num() - 1;
		Setting.Choices = MoveTemp(Choices);
		return Setting;
	}

	/** In the order in which a screen shows them. */
	TArray<FZoomiesSetting> MakeTable()
	{
		using namespace ZoomiesSettings;
		const FText Flying = LOCTEXT("Flying", "Flying");
		const FText Screen = LOCTEXT("Screen", "Picture");
		const FText Sound = LOCTEXT("Sound", "Sound");
		const FText Percent = LOCTEXT("Percent", "{0}%");
		FZoomiesSetting MusicLoudness = Slider(MusicVolume, Sound, 0.5, 0.0, 1.0, 0.05, 100.0, Percent, LOCTEXT("MusicVolume", "Music volume"), FText::GetEmpty());
		MusicLoudness.Needs = Music;
		return
		{
			Switch(Parachute, Flying, false, LOCTEXT("Parachute", "Parachute"),
				LOCTEXT("ParachuteHelp", "Wear one, and G opens it. Without it, nothing breaks the first fall.")),
			Switch(FirstPerson, Flying, false, LOCTEXT("FirstPerson", "Through his eyes"),
				LOCTEXT("FirstPersonHelp", "Fly in first person. V switches in flight.")),
			Switch(LaserHold, Flying, false, LOCTEXT("LaserHold", "Hold for laser eyes"),
				LOCTEXT("LaserHoldHelp", "They burn only while you hold the key. Otherwise one press starts them and the next one stops them.")),
			Slider(MouseSpeed, Flying, 1.0, 0.2, 3.0, 0.1, 100.0, Percent, LOCTEXT("MouseSpeed", "Mouse speed"),
				LOCTEXT("MouseSpeedHelp", "How far a move of the mouse turns him.")),
			Switch(InvertLook, Flying, false, LOCTEXT("InvertLook", "Upside-down mouse"),
				LOCTEXT("InvertLookHelp", "Pull the mouse back to look up, as in an airplane.")),
			Slider(FieldOfView, Flying, 0.0, -15.0, 25.0, 1.0, 1.0, LOCTEXT("Degrees", "{0}°"), LOCTEXT("FieldOfView", "Wider view"),
				LOCTEXT("FieldOfViewHelp", "Wider feels faster and shows more. Narrower looks calmer.")),
			Slider(CameraShake, Flying, 1.0, 0.0, 1.5, 0.05, 100.0, Percent, LOCTEXT("CameraShake", "Camera shake"),
				LOCTEXT("CameraShakeHelp", "Turn it down if flying makes you queasy.")),

			Switch(FullScreen, Screen, false, LOCTEXT("FullScreen", "Full screen"), LOCTEXT("FullScreenHelp", "Fills the whole display.")),
			Choice(Buildings, Screen, 0, { LOCTEXT("GoogleBuildings", "Google's photos"), LOCTEXT("OwnBuildings", "Our own homes") },
				LOCTEXT("Buildings", "Buildings"), LOCTEXT("BuildingsHelp", "Google's match the real place. Lasers can only break our own.")),
			Switch(Readings, Screen, true, LOCTEXT("Readings", "Speed and height"),
				LOCTEXT("ReadingsHelp", "Shows them in flight.")),
			Switch(Hints, Screen, true, LOCTEXT("Hints", "Key hints"),
				LOCTEXT("HintsHelp", "Says which key does what, at the moment it helps.")),
			Choice(Units, Screen, 0, { LOCTEXT("Miles", "mph and feet"), LOCTEXT("Metres", "km/h and meters") },
				LOCTEXT("Units", "Units"), LOCTEXT("UnitsHelp", "For speed and height.")),

			Switch(Music, Sound, true, LOCTEXT("Music", "Music"), LOCTEXT("MusicHelp", "Lofi jazz while you fly.")),
			MusicLoudness,
			Slider(FlightVolume, Sound, 0.5, 0.0, 1.0, 0.05, 100.0, Percent, LOCTEXT("FlightVolume", "Flying"),
				LOCTEXT("FlightVolumeHelp", "Wind, sonic booms, landings and water.")),
			Slider(LaserVolume, Sound, 0.5, 0.0, 1.0, 0.05, 100.0, Percent, LOCTEXT("LaserVolume", "Laser eyes"),
				LOCTEXT("LaserVolumeHelp", "The beams and everything they break.")),
		};
	}
}

UZoomiesSettings* UZoomiesSettings::Get(const UObject* WorldContext)
{
	const UWorld* World = GEngine ? GEngine->GetWorldFromContextObject(WorldContext, EGetWorldErrorMode::ReturnNull) : nullptr;
	const UGameInstance* Game = World ? World->GetGameInstance() : nullptr;
	return Game ? Game->GetSubsystem<UZoomiesSettings>() : nullptr;
}

void UZoomiesSettings::Initialize(FSubsystemCollectionBase& Collection)
{
	Super::Initialize(Collection);
	All = MakeTable();
	for (const FZoomiesSetting& Setting : All)
	{
		double Value = Setting.Usual;
		GConfig->GetDouble(Section, *Setting.Name.ToString(), Value, GGameUserSettingsIni);
		Values.Add(Setting.Name, FMath::Clamp(Value, Setting.Min, Setting.Max));
	}
	TArray<FString> Lines;
	GConfig->GetSection(SeenSection, Lines, GGameUserSettingsIni);
	for (const FString& Line : Lines)
	{
		FString Thing;
		if (Line.Split(TEXT("="), &Thing, nullptr)) Seen.Add(FName(*Thing));
	}
}

const FZoomiesSetting* UZoomiesSettings::Find(FName Name) const
{
	return All.FindByPredicate([Name](const FZoomiesSetting& Setting) { return Setting.Name == Name; });
}

double UZoomiesSettings::GetValue(FName Name) const
{
	const double* Value = Values.Find(Name);
	if (!Value) UE_LOG(LogZoomies, Error, TEXT("There is no setting called %s."), *Name.ToString());
	return Value ? *Value : 0.0;
}

void UZoomiesSettings::SetValue(FName Name, double Value)
{
	const FZoomiesSetting* Setting = Find(Name);
	if (!Setting) return;
	Value = FMath::Clamp(Value, Setting->Min, Setting->Max);
	double& Now = Values.FindChecked(Name);
	if (Now == Value) return;
	Now = Value;
	GConfig->SetDouble(Section, *Name.ToString(), Value, GGameUserSettingsIni);
	GConfig->Flush(false, GGameUserSettingsIni);
	OnChanged.Broadcast(Name);
}

void UZoomiesSettings::ResetAll()
{
	for (const FZoomiesSetting& Setting : All) SetValue(Setting.Name, Setting.Usual);
	Seen.Empty();
	GConfig->EmptySection(SeenSection, GGameUserSettingsIni);
	GConfig->Flush(false, GGameUserSettingsIni);
}

void UZoomiesSettings::SetSeen(FName Thing)
{
	if (HasSeen(Thing)) return;
	Seen.Add(Thing);
	GConfig->SetBool(SeenSection, *Thing.ToString(), true, GGameUserSettingsIni);
	GConfig->Flush(false, GGameUserSettingsIni);
}

#undef LOCTEXT_NAMESPACE
