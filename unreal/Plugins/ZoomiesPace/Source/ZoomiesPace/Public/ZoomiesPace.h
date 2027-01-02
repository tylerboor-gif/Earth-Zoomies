#pragma once

#include "CoreMinimal.h"
#include "Subsystems/WorldSubsystem.h"

#include "ZoomiesPace.generated.h"

/** What the player wants of the picture. Automatic: as good as this computer can keep smooth. The others stay as they are. */
UENUM()
enum class EZoomiesPicture : uint8 { Automatic, Smooth, Balanced, Sharp };

struct FPaceLook;
struct FZoomiesPaceInner;

/**
 * Keeps the game smooth. It picks Unreal's settings for this computer, steps down when flying gets slow and up again
 * when there is much to spare, and tells the log what was slow. It never says where.
 */
UCLASS()
class ZOOMIESPACE_API UZoomiesPace : public UTickableWorldSubsystem
{
	GENERATED_BODY()

public:
	static UZoomiesPace* Get(const UObject* WorldContext);

	/** A new drop or visit begins and the player waits for it: the moment for whatever takes a while. */
	void Depart();
	/** Every frame of flying, with the metres to the ground. Without it the game counts as resting, like behind the menu. */
	void Fly(double Height);
	/**
	 * Everything on this piece of the Earth (FZoomiesClaim in ZoomiesStage.h) is a finished model with Nanite and a
	 * distance field. Trips that end there get the light that bounces and the fine shadows, as inside a wonder.
	 */
	void AddFinished(FName Claim);
	/** Into a wonder, or back out on Earth, while the gate's light hides the change. */
	void Enter(bool bWonder);

	/** At once, and remembered for the next start. Best behind a menu: everything stands still for a moment. */
	void SetWish(EZoomiesPicture Wish);
	EZoomiesPicture GetWish() const;
	/** A short name for how rich the picture is just now, for the settings. */
	FText GetLook() const;

	/**
	 * Tries a dozen settings for about 40 seconds and writes to the log what each of them costs on this computer. The last
	 * place has to stand behind an open menu, which should stay out of the way. False if it can't begin. Flying on ends it.
	 */
	bool Measure();
	/** From 0 to 1 while that goes on, and less than 0 otherwise. */
	float GetMeasured() const;

	/** Unreal is still preparing shaders. Whatever begins now will stutter. */
	bool IsPreparing() const;
	/** How many times coarser than usual the ground may be. */
	double GetGround() const;

	virtual bool ShouldCreateSubsystem(UObject* Outer) const override;
	virtual void OnWorldBeginPlay(UWorld& World) override;
	virtual void Deinitialize() override;
	virtual void Tick(float Seconds) override;
	virtual TStatId GetStatId() const override;

private:
	const FPaceLook& Look() const;
	/** Whether what surrounds him was made in advance, so that Lumen and virtual shadow maps have something to work with. */
	bool IsFinished() const;
	void Hold();
	void Show(bool bAll);
	void FitWindow();
	void Tidy(double Seconds);
	void Report();
	void ReportWay();
	void ExplainFreeze(double Milliseconds, double Graphics, bool bOnTheWay);
	void WarmUp(double Seconds);
	void Compare();
	void ListWork(double Settle);
	void StopComparing();
	void PutBack();
	void StartRecording();
	void StopRecording();
	void EndFlight();

	TSharedPtr<FZoomiesPaceInner> Inner;
};
