#pragma once

#include "Components/SynthComponent.h"
#include "CoreMinimal.h"
#include "Templates/PimplPtr.h"
#include "ZoomiesFlightComponent.h"

#include "ZoomiesFlightSound.generated.h"

/**
 * What flying sounds like. Put it on the pawn that has a UZoomiesFlightComponent; it finds that by
 * itself, follows it and hears its events. Nothing else has to be called.
 *
 * It is quiet while the game is paused and while the flight stands still behind a menu.
 */
UCLASS(ClassGroup = Zoomies, Config = GameUserSettings, meta = (BlueprintSpawnableComponent))
class ZOOMIESSOUND_API UZoomiesFlightSound : public USynthComponent
{
	GENERATED_BODY()

public:
	UZoomiesFlightSound(const FObjectInitializer& ObjectInitializer);

	virtual void BeginPlay() override;
	virtual void EndPlay(const EEndPlayReason::Type Reason) override;
	virtual void TickComponent(float DeltaTime, ELevelTick TickType, FActorComponentTickFunction* ThisTickFunction) override;

	/** From 0 to 1, remembered between sessions. */
	UFUNCTION(BlueprintCallable, Category = "Sound")
	void SetVolume(float NewVolume);
	UFUNCTION(BlueprintPure, Category = "Sound")
	float GetVolume() const { return Volume; }

protected:
	virtual bool Init(int32& SampleRate) override;
	virtual ISoundGeneratorPtr CreateSoundGenerator(const FSoundGeneratorInitParams& InParams) override;

private:
	UFUNCTION()
	void HearEvent(EZoomiesEvent Event, FVector Location, FVector Direction, double Speed, double Strength);

	UPROPERTY(Config) float Volume = 0.5f;
	UPROPERTY(Transient) TObjectPtr<UZoomiesFlightComponent> Flight;

	TPimplPtr<struct FZoomiesFlightSoundMind> Mind;
	double NextTry = 0.0;
};
