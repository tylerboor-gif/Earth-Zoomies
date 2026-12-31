#include "ZoomiesFlightSound.h"

#include "../Core/Director.h"

#include "Async/Async.h"
#include "Engine/World.h"
#include "GameFramework/Actor.h"
#include "HAL/PlatformTime.h"
#include "Interfaces/IPluginManager.h"
#include "Logging/LogMacros.h"
#include "Misc/FileHelper.h"
#include "Misc/Paths.h"
#include "Misc/ScopeLock.h"

DEFINE_LOG_CATEGORY_STATIC(LogZoomiesSound, Log, All);

namespace
{
	/** The sounds, made once for as long as the game runs. */
	std::shared_ptr<const zsound::Library> SharedNoises()
	{
		static const std::shared_ptr<zsound::Library> Noises = []
		{
			auto Made = std::make_shared<zsound::Library>();
			const TSharedPtr<IPlugin> Plugin = IPluginManager::Get().FindPlugin(TEXT("ZoomiesSound"));
			const FString Folder = Plugin ? FPaths::Combine(Plugin->GetBaseDir(), TEXT("Resources"), TEXT("Sounds")) : FString();
			Async(EAsyncExecution::ThreadPool, [Made, Folder]
			{
				for (int32 Index = 0; Index < 3; ++Index)
				{
					const FString File = FPaths::Combine(Folder, FString::Printf(TEXT("Scream%d.wav"), Index + 1));
					TArray<uint8> Bytes;
					const auto Which = static_cast<zsound::Noise>(static_cast<int32>(zsound::Noise::Scream1) + Index);
					if (!FFileHelper::LoadFileToArray(Bytes, *File) || !Made->Read(Which, Bytes.GetData(), static_cast<std::size_t>(Bytes.Num())))
					{
						UE_LOG(LogZoomiesSound, Warning, TEXT("%s could not be read. The rest goes on without it."), *File);
					}
				}
				Made->Bake();
				UE_LOG(LogZoomiesSound, Log, TEXT("The sounds of flying are ready."));
			});
			return Made;
		}();
		return Noises;
	}

	/** Runs on the sound thread and holds nothing of the game but the desk. */
	class FDeskGenerator final : public ISoundGenerator
	{
	public:
		explicit FDeskGenerator(std::shared_ptr<zsound::Desk> InDesk) : Desk(MoveTemp(InDesk)) {}
		virtual int32 OnGenerateAudio(float* OutAudio, int32 NumSamples) override
		{
			Desk->Render(OutAudio, NumSamples / 2);
			return NumSamples;
		}

	private:
		std::shared_ptr<zsound::Desk> Desk;
	};

	zsound::Doing DoingOf(EZoomiesMove Move)
	{
		switch (Move)
		{
		case EZoomiesMove::Ground: return zsound::Doing::Ground;
		case EZoomiesMove::Fall: return zsound::Doing::Fall;
		case EZoomiesMove::Flight: return zsound::Doing::Flight;
		case EZoomiesMove::Parachute: return zsound::Doing::Parachute;
		case EZoomiesMove::HeroLanding: return zsound::Doing::HeroLanding;
		case EZoomiesMove::Knockback: return zsound::Doing::Knockback;
		case EZoomiesMove::Skipping: return zsound::Doing::Skipping;
		case EZoomiesMove::Underwater: return zsound::Doing::Underwater;
		// The flight is getting one more after these: swimming at the surface.
		default: return zsound::Doing::Swimming;
		}
	}
}

struct FZoomiesFlightSoundMind
{
	zsound::Director Director{FPlatformTime::Cycles()};
	/** Changes only when the sound starts anew. The lock is for the sound engine, which picks it up on a thread of its own. */
	std::shared_ptr<zsound::Desk> Desk;
	FCriticalSection Lock;
};

UZoomiesFlightSound::UZoomiesFlightSound(const FObjectInitializer& ObjectInitializer) : Super(ObjectInitializer)
{
	NumChannels = 2;
	bAllowSpatialization = false;
	// It fades out by itself when the game is paused. Being cut off by Unreal would click.
	bIsUISound = true;
	PrimaryComponentTick.bCanEverTick = true;
	PrimaryComponentTick.bTickEvenWhenPaused = true;
	PrimaryComponentTick.TickGroup = TG_PostPhysics;
	Mind = MakePimpl<FZoomiesFlightSoundMind>();
}

void UZoomiesFlightSound::BeginPlay()
{
	Super::BeginPlay();
	SharedNoises();
	Flight = GetOwner()->FindComponentByClass<UZoomiesFlightComponent>();
	if (!Flight)
	{
		UE_LOG(LogZoomiesSound, Warning, TEXT("%s has no flight to listen to."), *GetOwner()->GetName());
		SetComponentTickEnabled(false);
		return;
	}
	Flight->OnFlightEvent.AddUniqueDynamic(this, &UZoomiesFlightSound::HearEvent);
	AddTickPrerequisiteComponent(Flight);
	Start();
	if (!Mind->Desk) UE_LOG(LogZoomiesSound, Warning, TEXT("Unreal has no sound here. The game goes on without the sounds of flying."));
}

void UZoomiesFlightSound::EndPlay(const EEndPlayReason::Type Reason)
{
	if (Flight) Flight->OnFlightEvent.RemoveDynamic(this, &UZoomiesFlightSound::HearEvent);
	Stop();
	Super::EndPlay(Reason);
}

bool UZoomiesFlightSound::Init(int32& SampleRate)
{
	NumChannels = 2;
	if (SampleRate <= 0) SampleRate = 48000;
	auto Desk = std::make_shared<zsound::Desk>(SharedNoises(), static_cast<double>(SampleRate));
	const FScopeLock Held(&Mind->Lock);
	Mind->Desk = MoveTemp(Desk);
	return true;
}

ISoundGeneratorPtr UZoomiesFlightSound::CreateSoundGenerator(const FSoundGeneratorInitParams&)
{
	const FScopeLock Held(&Mind->Lock);
	if (!Mind->Desk) return nullptr;
	return MakeShared<FDeskGenerator, ESPMode::ThreadSafe>(Mind->Desk);
}

void UZoomiesFlightSound::TickComponent(float DeltaTime, ELevelTick TickType, FActorComponentTickFunction* ThisTickFunction)
{
	Super::TickComponent(DeltaTime, TickType, ThisTickFunction);
	// Something may have stopped it, such as another pair of headphones.
	const double Now = FPlatformTime::Seconds();
	if (!IsPlaying() && Now > NextTry)
	{
		NextTry = Now + 2.0;
		Stop();
		Start();
	}
	if (!Mind->Desk || !Flight) return;
	zsound::Desk& Desk = *Mind->Desk;

	if (GetWorld()->IsPaused() || !Flight->IsComponentTickEnabled())
	{
		Mind->Director.Pause(Desk);
		return;
	}
	const FZoomiesFlightState& State = Flight->GetState();
	zsound::Moment Moment;
	Moment.What = DoingOf(State.Move);
	Moment.Speed = State.Speed;
	Moment.Mach = State.Mach;
	Moment.Clearance = State.Clearance;
	Moment.SeaHeight = State.SeaHeight;
	Moment.Load = State.Load;
	Moment.Canopy = State.Canopy;
	Moment.bBoosting = State.bBoosting;
	Moment.bOverWater = State.bOverWater;
	Moment.bOpeningFall = State.bOpeningFall;
	Moment.bWaiting = State.bWaiting;
	Mind->Director.Step(Desk, Moment, DeltaTime, Volume);
}

void UZoomiesFlightSound::HearEvent(EZoomiesEvent Event, FVector, FVector, double Speed, double Strength)
{
	if (!Mind->Desk) return;
	zsound::Desk& Desk = *Mind->Desk;
	zsound::Director& Director = Mind->Director;
	switch (Event)
	{
	case EZoomiesEvent::TakeOff: Director.TakeOff(Desk, Speed, Strength); break;
	case EZoomiesEvent::Touchdown: Director.Touchdown(Desk, Strength); break;
	case EZoomiesEvent::HeroLanding: Director.HeroLanding(Desk, Strength); break;
	case EZoomiesEvent::Scuff: Director.Scuff(Desk, Strength); break;
	case EZoomiesEvent::WallHit: Director.Hit(Desk, Strength, false); break;
	case EZoomiesEvent::Knockback: Director.Hit(Desk, Strength, true); break;
	case EZoomiesEvent::Smash: Director.Smash(Desk, Strength); break;
	case EZoomiesEvent::Shove: Director.Shove(Desk, Strength); break;
	case EZoomiesEvent::Splash: Director.Splash(Desk, Strength); break;
	case EZoomiesEvent::ParachuteOpen: Director.ChuteOpen(Desk); break;
	case EZoomiesEvent::ParachuteCut: Director.ChuteCut(Desk); break;
	case EZoomiesEvent::SonicBoom: Director.SonicBoom(Desk); break;
	case EZoomiesEvent::HypersonicSurge: Director.Surge(Desk); break;
	case EZoomiesEvent::GroundShock: Director.GroundShock(Desk); break;
	default: break;
	}
}

void UZoomiesFlightSound::SetVolume(float NewVolume)
{
	NewVolume = FMath::Clamp(NewVolume, 0.0f, 1.0f);
	if (NewVolume == Volume) return;
	Volume = NewVolume;
	// Saved with the class, so that the next flyer starts with it too.
	UZoomiesFlightSound* Shared = GetMutableDefault<UZoomiesFlightSound>();
	Shared->Volume = Volume;
	Shared->SaveConfig();
}
