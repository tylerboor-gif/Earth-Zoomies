#pragma once

#include "CoreMinimal.h"
#include "Subsystems/GameInstanceSubsystem.h"

#include "ZoomiesSettings.generated.h"

/** What the player can change. Names for code; the table in ZoomiesSettings.cpp has the words and the limits. */
namespace ZoomiesSettings
{
	// Flying
	inline const FName Parachute(TEXT("Parachute"));       // switch. Carried at all? Off: nothing breaks the first fall
	inline const FName FirstPerson(TEXT("FirstPerson"));   // switch. V turns it over as well
	inline const FName MouseSpeed(TEXT("MouseSpeed"));     // times the usual
	inline const FName InvertLook(TEXT("InvertLook"));     // switch
	inline const FName FieldOfView(TEXT("FieldOfView"));   // degrees more or less than the camera's own
	inline const FName CameraShake(TEXT("CameraShake"));   // times the usual, 0 is none
	inline const FName LaserHold(TEXT("LaserHold"));       // switch. On: the laser burns only while its key is down. Off: the key turns it on and off
	// Screen
	inline const FName FullScreen(TEXT("FullScreen"));     // switch
	inline const FName Buildings(TEXT("Buildings"));       // choice: 0 Google's, 1 our own. Only means something with a Google key
	inline const FName Readings(TEXT("Readings"));         // switch. Speed and height in flight
	inline const FName Hints(TEXT("Hints"));               // switch. Which key does what, at the moment it helps
	inline const FName Units(TEXT("Units"));               // choice: 0 mph and feet, 1 km/h and metres
	// Sound
	inline const FName Music(TEXT("Music"));               // switch
	inline const FName MusicVolume(TEXT("MusicVolume"));   // 0 to 1
	inline const FName FlightVolume(TEXT("FlightVolume")); // 0 to 1. Wind, booms, landings, water
	inline const FName LaserVolume(TEXT("LaserVolume"));   // 0 to 1. Laser and breaking things
}

enum class EZoomiesSettingKind : uint8 { Switch, Slider, Choice };

struct FZoomiesSetting
{
	FName Name;
	FText Group;
	FText Title;
	/** One line that says what it does. */
	FText Help;
	EZoomiesSettingKind Kind = EZoomiesSettingKind::Switch;
	/** A switch is 0 or 1, a choice is its number in Choices. */
	double Usual = 0.0;
	double Min = 0.0;
	double Max = 1.0;
	double Step = 1.0;
	TArray<FText> Choices;
	/** How a slider's value is written: "{0}", "{0}%" and so on, with the value times Shown. */
	FText Written;
	double Shown = 1.0;
	/** Means something only while this switch is on. None: always. */
	FName Needs;
};

DECLARE_MULTICAST_DELEGATE_OneParam(FZoomiesSettingChanged, FName);

/**
 * The player's settings, kept between sessions. A screen draws whatever GetAll lists, so a new setting is one line in
 * the table and nothing else. Read the value when you need it, or listen to OnChanged.
 */
UCLASS()
class ZOOMIESCORE_API UZoomiesSettings : public UGameInstanceSubsystem
{
	GENERATED_BODY()

public:
	/** Null where no game is running. */
	static UZoomiesSettings* Get(const UObject* WorldContext);

	virtual void Initialize(FSubsystemCollectionBase& Collection) override;

	const TArray<FZoomiesSetting>& GetAll() const { return All; }
	const FZoomiesSetting* Find(FName Name) const;

	double GetValue(FName Name) const;
	bool IsOn(FName Name) const { return GetValue(Name) > 0.5; }
	int32 GetChoice(FName Name) const { return FMath::RoundToInt32(GetValue(Name)); }
	/** Kept within the setting's limits. */
	void SetValue(FName Name, double Value);
	void Toggle(FName Name) { SetValue(Name, IsOn(Name) ? 0.0 : 1.0); }
	/** All of them as they were when the game was new. */
	void ResetAll();

	/** Small things to remember for good, such as which hints the player no longer needs. ResetAll forgets them. */
	bool HasSeen(FName Thing) const { return Seen.Contains(Thing); }
	void SetSeen(FName Thing);

	/** Told after a value has changed, once for each. */
	FZoomiesSettingChanged OnChanged;

private:
	TArray<FZoomiesSetting> All;
	TMap<FName, double> Values;
	TSet<FName> Seen;
};
