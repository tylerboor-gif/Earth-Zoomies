#include "ZoomiesFlightComponent.h"

#include "Components/PrimitiveComponent.h"
#include "Engine/DamageEvents.h"
#include "Engine/OverlapResult.h"
#include "Engine/World.h"
#include "GameFramework/Pawn.h"
#include "Kismet/GameplayStatics.h"
#include "PhysicalMaterials/PhysicalMaterial.h"

#include "../Core/Flight.h"
#include "ZoomiesFlightSettings.h"
#include "ZoomiesPlanet.h"

namespace
{
	const FName WaterTag(TEXT("Water"));
	constexpr double DefaultBreakEnergy = 40;  // kilojoules, for a bare ZoomiesBreakable tag
	constexpr double IgnoreSeconds = 0.5;

	// The flight model uses Unreal's axes, in metres. This is the only place the two units meet.
	zoomies::Vec ToMetres(const FVector& V) { return {V.X / 100, V.Y / 100, V.Z / 100}; }
	FVector ToCm(zoomies::Vec V) { return FVector(V.x * 100, V.y * 100, V.z * 100); }
	zoomies::Vec Same(const FVector& V) { return {V.X, V.Y, V.Z}; }
	FVector Same(zoomies::Vec V) { return FVector(V.x, V.y, V.z); }

	double BreakEnergyOf(const UPrimitiveComponent& Component)
	{
		for (const FName& Tag : Component.ComponentTags)
		{
			const FString Text = Tag.ToString();
			if (!Text.StartsWith(TEXT("ZoomiesBreakable"))) continue;
			FString Name, Value;
			return Text.Split(TEXT("="), &Name, &Value) ? FCString::Atod(*Value) : DefaultBreakEnergy;
		}
		return -1;
	}

	bool IsWater(const FHitResult& Hit)
	{
		const UPrimitiveComponent* Component = Hit.GetComponent();
		if (Component && Component->ComponentHasTag(WaterTag)) return true;
		return Hit.PhysMaterial.IsValid() && Hit.PhysMaterial->GetName().Contains(TEXT("Water"));
	}

	struct FUnrealWorld final : zoomies::World
	{
		TWeakObjectPtr<UZoomiesFlightComponent> Owner;
		TWeakObjectPtr<UObject> Planet;
		struct FIgnored { TWeakObjectPtr<UPrimitiveComponent> Component; double Until; };
		TArray<FIgnored> Ignored;
		TArray<FHitResult> Touched;  // this frame's hits; an id is a place in this list, from 1

		zoomies::Vec up(zoomies::Vec At) const override
		{
			const IZoomiesPlanet* Asked = Cast<IZoomiesPlanet>(Planet.Get());
			return Asked ? Same(Asked->GetUpAt(ToCm(At)).GetSafeNormal(UE_SMALL_NUMBER, FVector::UpVector)) : zoomies::Vec{0, 0, 1};
		}

		double seaHeight(zoomies::Vec At) const override
		{
			const IZoomiesPlanet* Asked = Cast<IZoomiesPlanet>(Planet.Get());
			return Asked ? Asked->GetSeaHeightAt(ToCm(At)) : At.z;
		}

		/** Water that says so, or ground that the map knows to be water: Google's sea is one skin with the land. */
		bool IsWaterHere(const FHitResult& Hit, const FVector& Up) const
		{
			if (IsWater(Hit)) return true;
			const UPrimitiveComponent* Component = Hit.GetComponent();
			if (!Component || (Component->Mobility == EComponentMobility::Movable && Component->IsSimulatingPhysics())) return false;
			if (FVector::DotProduct(Hit.ImpactNormal, Up) < 0.5) return false;  // a quay or a hull
			const IZoomiesPlanet* Asked = Cast<IZoomiesPlanet>(Planet.Get());
			double Above = 0, Shore = 0;
			if (!Asked || !Asked->GetWaterAt(Hit.ImpactPoint, Above, Shore)) return false;
			// The two maps differ by a metre or two at the shore, and in height with the tide.
			return Shore > 1.5 && Above < 2.5 && Above > -6;
		}

		FCollisionQueryParams Params() const
		{
			FCollisionQueryParams Out(SCENE_QUERY_STAT(ZoomiesFlight), false, Owner->GetOwner());
			Out.bReturnPhysicalMaterial = true;
			for (const FIgnored& Entry : Ignored)
			{
				if (const UPrimitiveComponent* Component = Entry.Component.Get()) Out.AddIgnoredComponent(Component);
			}
			return Out;
		}

		bool sweep(zoomies::Vec From, zoomies::Vec To, zoomies::Hit& Out) override
		{
			Out = {};
			const UPrimitiveComponent* Body = Owner.IsValid() ? Owner->UpdatedPrimitive.Get() : nullptr;
			const UWorld* Scene = Owner.IsValid() ? Owner->GetWorld() : nullptr;
			if (!Body || !Scene) return false;
			FHitResult Hit;
			const FQuat Upright = FQuat::FindBetweenNormals(FVector::UpVector, Same(up(From)));
			if (!Scene->SweepSingleByChannel(Hit, ToCm(From), ToCm(To), Upright, ECC_Pawn, Body->GetCollisionShape(),
				Params(), FCollisionResponseParams(Body->GetCollisionResponseToChannels()))) return false;

			UPrimitiveComponent* Component = Hit.GetComponent();
			Out.time = Hit.Time;
			Out.point = ToMetres(Hit.ImpactPoint);
			Out.normal = Same(Hit.Normal.GetSafeNormal(UE_SMALL_NUMBER, FVector::UpVector));
			Out.inside = Hit.bStartPenetrating;
			Out.depth = Hit.PenetrationDepth / 100;
			Out.water = IsWaterHere(Hit, Same(up(From)));
			if (Component)
			{
				if (Component->IsSimulatingPhysics(Hit.BoneName))
				{
					const FBodyInstance* Instance = Component->GetBodyInstance(Hit.BoneName);
					Out.mass = Instance ? Instance->GetBodyMass() : Component->GetMass();
					Out.velocity = ToMetres(Component->GetPhysicsLinearVelocityAtPoint(Hit.ImpactPoint, Hit.BoneName));
				}
				else
				{
					Out.velocity = ToMetres(Component->GetComponentVelocity());
					Out.breakEnergy = BreakEnergyOf(*Component);
				}
			}
			Out.id = Touched.Add(Hit) + 1;
			return true;
		}

		// A thin line is enough far off, and much lighter than sweeping him through a whole town of triangles.
		bool below(zoomies::Vec From, zoomies::Vec Down, double Reach, zoomies::Hit& Out) override
		{
			Out = {};
			if (!Owner.IsValid() || !Owner->UpdatedPrimitive) return false;
			const FVector At = ToCm(From);
			FHitResult Hit;
			if (!Owner->GetWorld()->LineTraceSingleByChannel(Hit, At, At + Same(Down) * (Reach * 100), ECC_Pawn, Params(),
				FCollisionResponseParams(Owner->UpdatedPrimitive->GetCollisionResponseToChannels()))) return false;
			const double Feet = Owner->UpdatedPrimitive->GetCollisionShape().GetCapsuleHalfHeight() / 100;
			Out.time = FMath::Max(0.0, FVector::Dist(At, Hit.ImpactPoint) / 100 - Feet) / Reach;
			Out.point = ToMetres(Hit.ImpactPoint);
			Out.normal = Same(Hit.ImpactNormal);
			// From high up it doesn't matter yet, and the map would be loaded for every place he passes.
			Out.water = Out.time * Reach < 600 ? IsWaterHere(Hit, -Same(Down)) : IsWater(Hit);
			return true;
		}

		void ignore(int Id) override
		{
			if (!Touched.IsValidIndex(Id - 1) || !Owner.IsValid()) return;
			Ignored.Add({Touched[Id - 1].Component, Owner->GetWorld()->GetTimeSeconds() + IgnoreSeconds});
		}

		// Map ground is one-sided: seen from below it isn't there. Look for it from above.
		bool rescue(zoomies::Vec From, zoomies::Vec& To) override
		{
			if (!Owner.IsValid() || !Owner->UpdatedPrimitive) return false;
			const FVector Up = Same(up(From)), At = ToCm(From);
			FHitResult Hit;
			if (!Owner->GetWorld()->LineTraceSingleByChannel(Hit, At + Up * 900000, At, ECC_Pawn, Params())) return false;
			To = ToMetres(Hit.ImpactPoint + Up * (Owner->UpdatedPrimitive->GetCollisionShape().GetCapsuleHalfHeight() + 5));
			return true;
		}
	};
}

struct UZoomiesFlightComponent::FImpl
{
	FUnrealWorld World;
	zoomies::Flight Flight{World};
	zoomies::Input Input;
	struct FPending { double At; FVector Location; double Pascals; };
	TArray<FPending> Pending;  // booms still on their way to the ground
	double LastShock = -1;
	bool bPlaced = false;
	struct FUpgrade { TMap<FName, double> Times, Plus; };
	TMap<FName, FUpgrade> Upgrades;
};

UZoomiesFlightComponent::UZoomiesFlightComponent()
{
	PrimaryComponentTick.bCanEverTick = true;
	PrimaryComponentTick.TickGroup = TG_PrePhysics;
	Impl = MakePimpl<FImpl>();
	Impl->World.Owner = this;
}

void UZoomiesFlightComponent::BeginPlay()
{
	Super::BeginPlay();
	// Nobody has said where he starts, so he starts where the pawn was put.
	if (!Impl->bPlaced && UpdatedComponent) PlaceAt(UpdatedComponent->GetComponentLocation(), UpdatedComponent->GetForwardVector());
}

const zoomies::Flight& UZoomiesFlightComponent::GetFlight() const { return Impl->Flight; }

EZoomiesFooting UZoomiesFlightComponent::GetFootingAt(const FVector& Location, const FVector& Out, FLinearColor& OutColor) const
{
	const IZoomiesPlanet* Asked = Cast<IZoomiesPlanet>(Impl->World.Planet.Get());
	return Asked ? Asked->GetFootingAt(Location, Out, OutColor) : EZoomiesFooting::Paving;
}

void UZoomiesFlightComponent::SetPlanet(UObject* InPlanet)
{
	Impl->World.Planet = InPlanet && InPlanet->Implements<UZoomiesPlanet>() ? InPlanet : nullptr;
}

void UZoomiesFlightComponent::StartDrop(FVector Location, FVector Heading, double MetresPerSecond)
{
	Impl->bPlaced = true;
	Impl->Pending.Reset();
	Impl->LastShock = -1;
	Tune();
	Impl->Flight.startDrop(ToMetres(Location), Same(Heading), MetresPerSecond);
	Show();
}

void UZoomiesFlightComponent::Carry(FVector Location, FVector VelocityCmPerSecond, double Inside)
{
	Impl->bPlaced = true;
	if (!Impl->Flight.carried()) Impl->Pending.Reset();
	Impl->Flight.carry(ToMetres(Location), ToMetres(VelocityCmPerSecond), Inside);
	Show();
}

void UZoomiesFlightComponent::Launch(FVector Location, FVector VelocityCmPerSecond)
{
	PlaceAt(Location, VelocityCmPerSecond.IsNearlyZero() ? FVector::ForwardVector : VelocityCmPerSecond);
	Impl->Flight.launch(ToMetres(Location), ToMetres(VelocityCmPerSecond));
	Show();
}

void UZoomiesFlightComponent::SetUpgrade(FName Name, const TMap<FName, double>& Times, const TMap<FName, double>& Plus)
{
	zoomies::Tuning Tuning;
	for (const TMap<FName, double>* Numbers : {&Times, &Plus})
	{
		for (const TPair<FName, double>& Entry : *Numbers)
		{
			if (!zoomies::numberNamed(Tuning, TCHAR_TO_UTF8(*Entry.Key.ToString())))
			{
				UE_LOG(LogTemp, Warning, TEXT("Zoomies Flight: the upgrade %s changes %s, which is no number of the flight."), *Name.ToString(), *Entry.Key.ToString());
			}
		}
	}
	Impl->Upgrades.Add(Name, {Times, Plus});
	Tune();
}

void UZoomiesFlightComponent::ClearUpgrades()
{
	Impl->Upgrades.Reset();
	Tune();
}

/** The numbers from Project Settings, with his upgrades on top. */
void UZoomiesFlightComponent::Tune()
{
	zoomies::Tuning& Tuning = Impl->Flight.tune;
	Tuning = GetDefault<UZoomiesFlightSettings>()->ToTuning();
	const auto Each = [&Tuning](const TMap<FName, double>& Numbers, auto Change)
	{
		for (const TPair<FName, double>& Entry : Numbers)
		{
			if (double* Number = zoomies::numberNamed(Tuning, TCHAR_TO_UTF8(*Entry.Key.ToString()))) Change(*Number, Entry.Value);
		}
	};
	for (const TPair<FName, FImpl::FUpgrade>& Upgrade : Impl->Upgrades) Each(Upgrade.Value.Times, [](double& Number, double By) { Number *= By; });
	for (const TPair<FName, FImpl::FUpgrade>& Upgrade : Impl->Upgrades) Each(Upgrade.Value.Plus, [](double& Number, double By) { Number += By; });
}

void UZoomiesFlightComponent::PlaceAt(FVector Location, FVector Heading)
{
	Impl->bPlaced = true;
	Impl->Pending.Reset();
	Impl->LastShock = -1;
	Tune();
	Impl->Flight.place(ToMetres(Location), Same(Heading));
	Show();
}

void UZoomiesFlightComponent::RebaseWorld(const FTransform& OldToNew)
{
	const FQuat Turn = OldToNew.GetRotation();
	Impl->Flight.rebase(Same(Turn.GetAxisX()), Same(Turn.GetAxisY()), Same(Turn.GetAxisZ()), ToMetres(OldToNew.GetTranslation()));
	for (FImpl::FPending& Entry : Impl->Pending) Entry.Location = OldToNew.TransformPositionNoScale(Entry.Location);
	Show();
	OnRebased.Broadcast(OldToNew);
}

void UZoomiesFlightComponent::AddLook(double YawDegrees, double PitchDegrees)
{
	Impl->Input.yaw += FMath::DegreesToRadians(YawDegrees);
	Impl->Input.pitch += FMath::DegreesToRadians(PitchDegrees);
}

void UZoomiesFlightComponent::SetMove(double Forward, double Right)
{
	Impl->Input.forward = FMath::Clamp(Forward, -1.0, 1.0);
	Impl->Input.strafe = FMath::Clamp(Right, -1.0, 1.0);
}

void UZoomiesFlightComponent::SetRise(double Rise)
{
	if (Rise > 0.1 && Impl->Input.rise <= 0.1) Impl->Input.jump = true;
	Impl->Input.rise = FMath::Clamp(Rise, -1.0, 1.0);
}

void UZoomiesFlightComponent::SetBoost(bool bOn) { Impl->Input.boost = bOn; }
void UZoomiesFlightComponent::SetBrake(bool bOn) { Impl->Input.brake = bOn; }
void UZoomiesFlightComponent::PressParachute() { Impl->Input.parachute = true; }
void UZoomiesFlightComponent::PressHeroLanding() { Impl->Input.heroLanding = true; }

void UZoomiesFlightComponent::GetTravelForecast(FVector& Location, FVector& OutVelocity) const
{
	Location = ToCm(Impl->Flight.position());
	OutVelocity = ToCm(Impl->Flight.velocity());
}

FVector UZoomiesFlightComponent::GetAim() const { return Same(Impl->Flight.aim()); }
double UZoomiesFlightComponent::GetPractice() const { return Impl->Flight.practice(); }
void UZoomiesFlightComponent::SetPractice(double Seconds) { Impl->Flight.setPractice(Seconds); }

FQuat UZoomiesFlightComponent::GetBodyRotation() const
{
	const zoomies::Pose& Pose = Impl->Flight.pose();
	const FVector Up = Same(Impl->Flight.up());
	const FQuat Heading = FRotationMatrix::MakeFromZX(Up, Same(Pose.facing)).ToQuat();
	const FVector Right = Heading.GetAxisY();
	// Turning about his right side by a positive angle tips his head forward.
	const double Tip = Pose.tip();
	const FQuat Lying = FQuat(Right, Tip) * Heading;
	const FVector Travel = FMath::Lerp(Heading.GetAxisX(), Lying.GetAxisZ(), Pose.flat).GetSafeNormal(UE_SMALL_NUMBER, Heading.GetAxisX());
	// About his line of travel, a negative angle takes his right side down.
	return FQuat(Travel, -Pose.bank) * Lying;
}

void UZoomiesFlightComponent::TickComponent(float DeltaTime, ELevelTick TickType, FActorComponentTickFunction* ThisTickFunction)
{
	Super::TickComponent(DeltaTime, TickType, ThisTickFunction);
	if (ShouldSkipUpdate(DeltaTime) || !UpdatedPrimitive) return;

	const double Now = GetWorld()->GetTimeSeconds();
	Impl->World.Touched.Reset();
	Impl->World.Ignored.RemoveAll([Now](const FUnrealWorld::FIgnored& Entry) { return Entry.Until < Now || !Entry.Component.IsValid(); });

	Tune();
	Impl->Input.parachuteWorn = bWearsParachute;
	Impl->Input.autoParachute = bParachuteOpensByItself;
	Impl->Flight.waitForGround = bWaitForGround && Impl->World.Planet.IsValid();
	Impl->Flight.tick(DeltaTime, Impl->Input);
	Impl->Input.yaw = Impl->Input.pitch = 0;
	Impl->Input.jump = Impl->Input.parachute = Impl->Input.heroLanding = false;

	Show();
	PassOnEvents();
	for (int32 Index = Impl->Pending.Num() - 1; Index >= 0; --Index)
	{
		const FImpl::FPending Entry = Impl->Pending[Index];
		if (Entry.At > Now) continue;
		Impl->Pending.RemoveAtSwap(Index);
		Shock(Entry.Location, Entry.Pascals);
	}
	if (!Impl->Flight.carried()) Wake(DeltaTime);
}

/** Puts the pawn where the flight model says he is, and refreshes the state others read. */
void UZoomiesFlightComponent::Show()
{
	const zoomies::Flight& Flight = Impl->Flight;
	const zoomies::Pose& Pose = Flight.pose();
	State.Move = static_cast<EZoomiesMove>(Flight.mode());
	State.Speed = Flight.speed();
	State.Mach = Flight.mach();
	State.Clearance = Flight.clearance();
	State.SeaHeight = Impl->World.seaHeight(Flight.position());
	State.Bank = FMath::RadiansToDegrees(Pose.bank);
	State.Climb = FMath::RadiansToDegrees(Pose.climb);
	State.Flat = Pose.flat;
	State.Clumsy = Pose.clumsy;
	State.Load = Pose.load;
	State.Canopy = Pose.canopy;
	State.Progress = Pose.progress;
	State.Depth = Pose.depth;
	State.TurnRate = FMath::RadiansToDegrees(Flight.yawRate());
	State.bBoosting = Flight.boosting();
	State.bOverWater = Flight.overWater();
	State.bWaiting = Flight.waiting();
	State.HeldSeconds = Flight.heldFor();
	State.bDiving = Flight.diving();
	State.bFeetDown = Flight.feetDown();
	State.bCarried = Flight.carried();
	State.bOpeningFall = Flight.openingFall();

	Velocity = ToCm(Flight.velocity());
	if (!UpdatedComponent) return;
	const FQuat Upright = FRotationMatrix::MakeFromZX(Same(Flight.up()), Same(Pose.facing)).ToQuat();
	// Already swept by the flight model, so this only sets it down.
	UpdatedComponent->SetWorldLocationAndRotation(ToCm(Flight.position()), Upright, false, nullptr, ETeleportType::TeleportPhysics);
	UpdateComponentVelocity();
}

void UZoomiesFlightComponent::PassOnEvents()
{
	APawn* Him = GetPawnOwner();
	AController* Player = Him ? Him->GetController() : nullptr;
	const double Now = GetWorld()->GetTimeSeconds();
	// A copy: a listener may start a new drop, which clears the list.
	const std::vector<zoomies::Event> Events = Impl->Flight.events();
	for (const zoomies::Event& Event : Events)
	{
		const FVector At = ToCm(Event.at), Direction = Same(Event.direction);
		const FVector Impulse = ToCm(Event.impulse);  // kg m/s to Unreal's kg cm/s
		const FHitResult Hit = Impl->World.Touched.IsValidIndex(Event.id - 1) ? Impl->World.Touched[Event.id - 1] : FHitResult();
		UPrimitiveComponent* Component = Hit.GetComponent();
		// So that a log tells what happened to him.
		if (Event.what != zoomies::What::Scuff && Event.what != zoomies::What::GroundShock && Event.what != zoomies::What::Shove)
		{
			UE_LOG(LogTemp, Display, TEXT("Zoomies Flight: %s at %.0f m/s"), *StaticEnum<EZoomiesEvent>()->GetNameStringByValue(static_cast<int64>(Event.what)), Event.speed);
		}
		if (Event.what == zoomies::What::Shove && Component && Component->IsSimulatingPhysics(Hit.BoneName))
		{
			Component->WakeRigidBody(Hit.BoneName);
			Component->AddImpulseAtLocation(Impulse, Hit.ImpactPoint, Hit.BoneName);
		}
		if ((Event.what == zoomies::What::Shove || Event.what == zoomies::What::Smash) && Hit.GetActor())
		{
			UGameplayStatics::ApplyPointDamage(Hit.GetActor(), static_cast<float>(Event.energy), -Direction, Hit, Player, Him, nullptr);
		}
		if (Event.what == zoomies::What::Smash)
		{
			OnSmash.Broadcast(Hit, 100 * FMath::Clamp(FMath::Pow(Event.energy / 100, 1.0 / 3), 1.0, 5.0), Impulse);
		}
		if (Event.what == zoomies::What::SonicBoom || Event.what == zoomies::What::HeroLanding) Shock(At, Event.pressure);
		if (Event.what == zoomies::What::GroundShock)
		{
			const double Gap = 1 / FMath::Max(0.1, Impl->Flight.tune.ShocksPerSecond);
			if (Now + Event.delay < Impl->LastShock + Gap) continue;
			Impl->LastShock = Now + Event.delay;
			Impl->Pending.Add({Now + Event.delay, At, Event.pressure});
		}
		OnFlightEvent.Broadcast(static_cast<EZoomiesEvent>(Event.what), At, Direction, Event.speed, Event.strength);
	}
}

/** A boom or landing pushes loose things and damages what stands close enough, once for each. */
void UZoomiesFlightComponent::Shock(const FVector& Location, double Pascals)
{
	const zoomies::Tuning& Tune = Impl->Flight.tune;
	APawn* Him = GetPawnOwner();
	const double Radius = FMath::Min(Tune.BoomReach, FMath::Pow(FMath::Max(1.0, Pascals / 300), 4.0 / 3));  // no use under 300 Pa
	if (Radius < 1) return;
	TArray<FOverlapResult> Found;
	FCollisionObjectQueryParams Kinds;
	Kinds.AddObjectTypesToQuery(ECC_PhysicsBody);
	Kinds.AddObjectTypesToQuery(ECC_WorldDynamic);
	Kinds.AddObjectTypesToQuery(ECC_WorldStatic);
	GetWorld()->OverlapMultiByObjectType(Found, Location, FQuat::Identity, Kinds, FCollisionShape::MakeSphere(Radius * 100),
		FCollisionQueryParams(SCENE_QUERY_STAT(ZoomiesShock), false, GetOwner()));
	TSet<UPrimitiveComponent*> Pushed;
	struct FNearest { double Away = 1e9; UPrimitiveComponent* Component = nullptr; };
	TMap<AActor*, FNearest> Nearest;
	for (const FOverlapResult& Entry : Found)
	{
		UPrimitiveComponent* Component = Entry.GetComponent();
		if (!Component || Pushed.Contains(Component)) continue;
		Pushed.Add(Component);
		const FVector Centre = Component->Bounds.Origin;
		const double Size = Component->Bounds.SphereRadius / 100;
		const double Away = FMath::Max(1.0, FVector::Dist(Centre, Location) / 100 - Size);
		if (AActor* Actor = Entry.GetActor())
		{
			FNearest& Least = Nearest.FindOrAdd(Actor);
			if (Away < Least.Away) Least = {Away, Component};
		}
		if (!Component->IsSimulatingPhysics()) continue;
		const double Face = UE_PI * FMath::Square(FMath::Min(Size, 3.0)) * 0.5;
		const double Push = zoomies::shockPressure(Pascals, Away) * Face * Tune.BoomPushSeconds;
		const FVector Way = (Centre - Location).GetSafeNormal() + Same(Impl->Flight.up()) * 0.3;
		Component->WakeRigidBody();
		Component->AddImpulse(Way * (Push * 100));
	}
	for (const TPair<AActor*, FNearest>& Entry : Nearest)
	{
		const double Felt = zoomies::shockPressure(Pascals, Entry.Value.Away);
		if (Felt < Tune.ShockBreaksGlass || !IsValid(Entry.Key)) continue;
		FRadialDamageEvent Damage;
		Damage.Origin = Location;
		const float Kilojoules = static_cast<float>(Felt / 1000);
		// The fading with distance is already in the number, so ask Unreal for none of its own.
		const float Edge = static_cast<float>(Radius * 100);
		Damage.Params = FRadialDamageParams(Kilojoules, Kilojoules, Edge, Edge, 1.0f);
		const FVector Outward = (Entry.Value.Component->Bounds.Origin - Location).GetSafeNormal();
		Damage.ComponentHits.Add(FHitResult(Entry.Key, Entry.Value.Component, Location + Outward * (Entry.Value.Away * 100), -Outward));
		Entry.Key->TakeDamage(Kilojoules, Damage, Him ? Him->GetController() : nullptr, Him);
	}
	OnShock.Broadcast(Location, Radius * 100, Pascals);
}

/** The air he drags along tugs at loose things he passes close to. */
void UZoomiesFlightComponent::Wake(double DeltaSeconds)
{
	const zoomies::Flight& Flight = Impl->Flight;
	const zoomies::Tuning& Tune = Flight.tune;
	if (Flight.speed() < 25 || Flight.clearance() > 60 || Tune.WakeReach <= 0) return;
	TArray<FOverlapResult> Found;
	const FVector At = ToCm(Flight.position()), Moving = Same(Flight.velocity());
	// Long enough to cover this frame's path, so nothing is skipped at speed.
	const double Back = FMath::Min(Flight.speed() * DeltaSeconds, 60.0) / 2;
	const FVector Way = Moving.GetSafeNormal();
	const FVector Middle = At - Way * (Back * 100);
	GetWorld()->OverlapMultiByObjectType(Found, Middle, FRotationMatrix::MakeFromZ(Way).ToQuat(), FCollisionObjectQueryParams(ECC_PhysicsBody),
		FCollisionShape::MakeCapsule(Tune.WakeReach * 100, (Back + Tune.WakeReach) * 100),
		FCollisionQueryParams(SCENE_QUERY_STAT(ZoomiesWake), false, GetOwner()));
	TSet<UPrimitiveComponent*> Pushed;
	for (const FOverlapResult& Entry : Found)
	{
		UPrimitiveComponent* Component = Entry.GetComponent();
		if (!Component || Pushed.Contains(Component) || !Component->IsSimulatingPhysics()) continue;
		Pushed.Add(Component);
		const FVector Off = Component->GetComponentLocation() - Middle;
		const double Away = (Off - Way * FMath::Clamp(FVector::DotProduct(Off, Way), -Back * 100, Back * 100)).Size() / 100;
		const double Share = Tune.WakeShare * FMath::Square(FMath::Clamp(1 - Away / Tune.WakeReach, 0.0, 1.0));
		const FVector Wind = Moving * Share - Component->GetPhysicsLinearVelocity() / 100;
		const double Mass = FMath::Max(1.0, static_cast<double>(Component->GetMass()));
		const double Face = UE_PI * FMath::Square(FMath::Min(Component->Bounds.SphereRadius / 100, 3.0)) * 0.5;
		// Half the density of air, times area, times wind squared. Never faster than the wind itself.
		const double Gain = FMath::Min(0.6 * Face * Wind.Size() * DeltaSeconds / Mass, 1.0);
		Component->AddImpulse(Wind * (Gain * Mass * 100));
	}
}
