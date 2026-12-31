#pragma once

#include "CoreMinimal.h"
#include "Subsystems/WorldSubsystem.h"

#include "ZoomiesPace.generated.h"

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
	/** Into a wonder, or back out on Earth, while the gate's light hides the change. */
	void Enter(bool bWonder);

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
	void Report();
	void ExplainFreeze(double Milliseconds, double Graphics);
	void Compare();
	void StopComparing();
	void StartRecording();
	void StopRecording();
	void EndFlight();

	TSharedPtr<FZoomiesPaceInner> Inner;
};
