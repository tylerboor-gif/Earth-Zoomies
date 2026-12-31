#include "ZoomiesMusic.h"

#include "../Core/Jukebox.h"
#include "../Core/Tracks.h"

#include "Components/AudioComponent.h"
#include "Engine/Engine.h"
#include "Engine/GameInstance.h"
#include "Engine/StreamableManager.h"
#include "Engine/World.h"
#include "HAL/PlatformTime.h"
#include "Kismet/GameplayStatics.h"
#include "Logging/LogMacros.h"
#include "Misc/CommandLine.h"
#include "Misc/Parse.h"
#include "Misc/PackageName.h"
#include "Sound/SoundBase.h"
#include "UObject/SoftObjectPath.h"

DEFINE_LOG_CATEGORY_STATIC(LogZoomiesMusic, Log, All);

#define LOCTEXT_NAMESPACE "ZoomiesMusic"

namespace
{
	/** Unreal may drop a sound that is completely silent, so a deck that runs never is. */
	constexpr float Quietest = 0.0002f;

	const FString Folder(TEXT("/ZoomiesMusic/Music/"));

	FString NameOf(int32 Track)
	{
		return FString(zmusic::Titles[Track]).Replace(TEXT(" "), TEXT(""));
	}
}

struct FZoomiesMusicMind
{
	explicit FZoomiesMusicMind(uint32 Seed) : Box(zmusic::TrackCount, Seed) {}

	zmusic::Jukebox Box;
	FStreamableManager Loader;
	TSharedPtr<FStreamableHandle> Loading;
};

UZoomiesMusic* UZoomiesMusic::Get(const UObject* WorldContext)
{
	const UWorld* World = GEngine ? GEngine->GetWorldFromContextObject(WorldContext, EGetWorldErrorMode::ReturnNull) : nullptr;
	const UGameInstance* Game = World ? World->GetGameInstance() : nullptr;
	return Game ? Game->GetSubsystem<UZoomiesMusic>() : nullptr;
}

bool UZoomiesMusic::ShouldCreateSubsystem(UObject* Outer) const
{
	return Super::ShouldCreateSubsystem(Outer) && !FParse::Param(FCommandLine::Get(), TEXT("NoMusic"));
}

void UZoomiesMusic::Initialize(FSubsystemCollectionBase& Collection)
{
	Super::Initialize(Collection);
	Mind = MakePimpl<FZoomiesMusicMind>(FPlatformTime::Cycles());
	Mind->Box.SetVolume(bSwitchedOn, Volume);
	for (int32 Track = 0; Track < zmusic::TrackCount; ++Track)
	{
		if (FPackageName::DoesPackageExist(Folder + NameOf(Track))) continue;
		UE_LOG(LogZoomiesMusic, Warning, TEXT("%s is missing. The music goes on without it."), *NameOf(Track));
		Mind->Box.Remove(Track);
	}
	// The core ticker also runs while the game is paused and between levels.
	Ticker = FTSTicker::GetCoreTicker().AddTicker(FTickerDelegate::CreateUObject(this, &UZoomiesMusic::Tick), 0.0f);
}

void UZoomiesMusic::Deinitialize()
{
	FTSTicker::RemoveTicker(Ticker);
	for (TObjectPtr<UAudioComponent>& Deck : Decks)
	{
		if (Deck) Deck->Stop();
		Deck = nullptr;
	}
	Next = nullptr;
	Mind->Loading.Reset();
	Super::Deinitialize();
}

bool UZoomiesMusic::Tick(float)
{
	const UWorld* World = GetGameInstance()->GetWorld();
	if (!World || !World->HasBegunPlay()) return true;

	// The sound card goes on playing through a long frame, so real time counts here, not the game's.
	const double Now = FPlatformTime::Seconds();
	const double Seconds = LastTime > 0.0 ? Now - LastTime : 0.0;
	LastTime = Now;

	zmusic::Jukebox& Box = Mind->Box;
	UAudioComponent* Playing = Decks[Box.Front()];
	if (Box.IsRunning(Box.Front()) && !(Playing && Playing->IsPlaying())) Box.Cut();
	if (Box.Step(Seconds)) Start(*World);

	for (int32 Index = 0; Index < 2; ++Index)
	{
		UAudioComponent* Deck = Decks[Index];
		if (!Deck) continue;
		if (!Box.IsRunning(Index))
		{
			Deck->Stop();
			Decks[Index] = nullptr;
			continue;
		}
		Deck->SetPaused(Box.IsHalted());
		Deck->SetVolumeMultiplier(FMath::Max(static_cast<float>(Box.Gain(Index)), Quietest));
		Deck->SetLowPassFilterFrequency(static_cast<float>(Box.Cutoff()));
	}

	if (Mind->Loading)
	{
		if (Mind->Loading->HasLoadCompleted())
		{
			Next = Cast<USoundBase>(Mind->Loading->GetLoadedAsset());
			Mind->Loading.Reset();
			if (!Next) UE_LOG(LogZoomiesMusic, Warning, TEXT("A track could not be loaded. The music goes on without it."));
			Box.Loaded(Next ? Next->GetDuration() : 0.0);
		}
	}
	else if (const int32 Track = Box.Wanted(); Track >= 0)
	{
		const FString Name = NameOf(Track);
		Mind->Loading = Mind->Loader.RequestAsyncLoad(FSoftObjectPath(Folder + Name + TEXT(".") + Name), FStreamableDelegate());
		if (!Mind->Loading) Box.Loaded(0.0);
	}

	if (!Box.IsOver()) return true;
	UE_LOG(LogZoomiesMusic, Warning, TEXT("No music could be played. zoomiesmusic_setup.py makes it, see the plugin's README."));
	return false;
}

/** Puts the loaded track on the front deck. */
void UZoomiesMusic::Start(const UWorld& World)
{
	TObjectPtr<UAudioComponent>& Deck = Decks[Mind->Box.Front()];
	if (Deck) Deck->Stop();
	Deck = UGameplayStatics::CreateSound2D(&World, Next, Quietest, 1.0f, 0.0f, nullptr, /*bPersistAcrossLevelTransition=*/true, /*bAutoDestroy=*/false);
	Next = nullptr;
	// Null when the game runs without sound.
	if (!Deck)
	{
		Mind->Box.Cut();
		return;
	}
	Deck->SetUISound(true);          // goes on while the game is paused
	Deck->bIgnoreForFlushing = true; // and when a level ends
	Deck->SetLowPassFilterEnabled(true);
	Deck->Play();
}

void UZoomiesMusic::Duck(float Strength)
{
	Mind->Box.Duck(Strength);
}

void UZoomiesMusic::SetSubmerged(bool bUnder)
{
	Mind->Box.SetSubmerged(bUnder);
}

void UZoomiesMusic::SetSwitchedOn(bool bOn)
{
	if (bOn == bSwitchedOn) return;
	bSwitchedOn = bOn;
	Remember();
}

void UZoomiesMusic::SetVolume(float NewVolume)
{
	NewVolume = FMath::Clamp(NewVolume, 0.0f, 1.0f);
	if (NewVolume == Volume) return;
	Volume = NewVolume;
	Remember();
}

void UZoomiesMusic::Remember()
{
	Mind->Box.SetVolume(bSwitchedOn, Volume);
	SaveConfig();
}

FText UZoomiesMusic::GetCredit() const
{
	const int32 Track = Mind->Box.Track();
	if (Track < 0) return FText::GetEmpty();
	return FText::Format(LOCTEXT("Credit", "Music: {0} by Purrple Cat (purrplecat.com), edited, CC BY 4.0 (creativecommons.org/licenses/by/4.0)"),
		FText::FromString(FString(zmusic::Titles[Track])));
}

#undef LOCTEXT_NAMESPACE
