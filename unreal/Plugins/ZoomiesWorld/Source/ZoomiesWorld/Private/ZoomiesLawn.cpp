#include "ZoomiesLawn.h"

#include "Components/InstancedStaticMeshComponent.h"
#include "Engine/StaticMesh.h"
#include "GameFramework/Actor.h"
#include "HAL/IConsoleManager.h"
#include "ZoomiesWork.h"

namespace
{
	// As in place/grass.js.
	constexpr int32 Dots = 4096;
	constexpr double Square = 50.0;
	constexpr int32 Squares = 8;
	constexpr double Patch = Square * Squares;
	// Centimetres to the middle of a patch up to which each form is used, and a little more before it goes back.
	constexpr double Within[FZoomiesLawn::Forms] = { 550.0, 1400.0, 3200.0 };
	constexpr double Slack = 150.0;
	constexpr int32 PerFrame = 6;

	/** The coarsest form that is still good enough this far away, or none. */
	int32 FormAt(double Away, int32 Before, double Share)
	{
		for (int32 Form = 0; Form < FZoomiesLawn::Forms; Form++) if (Away < Within[Form] * Share + (Before != INDEX_NONE && Before <= Form ? Slack : 0.0)) return Form;
		return INDEX_NONE;
	}
}

void FZoomiesLawn::Sow(std::shared_ptr<const std::vector<uint8_t>> InMap)
{
	if (!InMap || InMap->size() != size_t(Dots) * Dots / 8) return;
	Map = InMap;
	for (auto& One : Patches) One.Value.bStale = true;
}

void FZoomiesLawn::Flatten(const FVector& Where, float Radius)
{
	Bare.Emplace(Where.X, Where.Y, Radius);
	for (auto& One : Patches) if (FVector2D::Distance(FVector2D(One.Key.X + .5, One.Key.Y + .5) * Patch, FVector2D(Where)) < Radius + Patch) One.Value.bStale = true;
}

bool FZoomiesLawn::Grows(double East, double North, const ZoomiesPlace::FPlace& Place) const
{
	const int32 X = FMath::FloorToInt32((East / Place.Wide + .5) * Dots), Y = FMath::FloorToInt32((.5 - North / Place.High) * Dots);
	if (X < 0 || Y < 0 || X >= Dots || Y >= Dots) return false;
	const int32 Dot = Y * Dots + X;
	return (*Map)[Dot >> 3] >> (Dot & 7) & 1;
}

bool FZoomiesLawn::IsGrass(const FVector& Where, const ZoomiesPlace::FPlace& Place) const
{
	const double East = Where.X / 100.0, North = Where.Y / -100.0;
	return Map && Grows(East, North, Place) && FMath::Abs(Where.Z / 100.0 - Place.DrawnAt(East, North)) < 1.5;
}

void FZoomiesLawn::Grow(AActor& Tile, const ZoomiesPlace::FPlace& Place, const FVector& Eye, const TArray<UStaticMesh*>& Models, TFunctionRef<void(UStaticMeshComponent*)> Paint)
{
	if (!Map) return;
	// Slower looks draw less far, and so grow less grass.
	static const IConsoleVariable* const Scale = IConsoleManager::Get().FindConsoleVariable(TEXT("r.ViewDistanceScale"));
	const double Share = Scale ? FMath::Clamp(static_cast<double>(Scale->GetFloat()), .4, 1.2) : 1.0;
	const double Up = FMath::Max(0.0, Eye.Z - Place.GroundAt(Eye.X / 100.0, Eye.Y / -100.0) * 100.0), Reach = Within[Forms - 1] * Share + Slack;
	// The last blades lie flat before the first patch is left out, as measured from its middle.
	const float Fade = static_cast<float>(Within[Forms - 1] * Share - Patch * .71);
	if (Fade != Faded)
	{
		Faded = Fade;
		for (const auto& One : Patches) if (UInstancedStaticMeshComponent* const Blades = One.Value.Blades.Get()) Blades->SetCustomPrimitiveDataFloat(0, Faded);
	}
	const bool bNear = Up < Reach && FMath::Abs(Eye.X) < Place.Wide * 50.0 + Reach && FMath::Abs(Eye.Y) < Place.High * 50.0 + Reach;
	if (!bNear && Patches.IsEmpty()) return;
	const FZoomiesWork Doing(TEXT("homes: grass"));
	const auto AwayOf = [&Eye, Up](const FIntPoint& At) { return FMath::Sqrt(FVector2D::DistSquared(FVector2D(At.X + .5, At.Y + .5) * Patch, FVector2D(Eye)) + Up * Up); };
	for (auto It = Patches.CreateIterator(); It; ++It)
	{
		if (bNear && AwayOf(It->Key) < Reach) continue;
		if (UInstancedStaticMeshComponent* const Blades = It->Value.Blades.Get())
		{
			Blades->ClearInstances();
			Idle.Add(Blades);
		}
		It.RemoveCurrent();
	}
	if (!bNear) return;
	// The nearest first, a few in each frame.
	TArray<TPair<double, FIntPoint>> Due;
	const int32 Wide = FMath::CeilToInt32(Reach / Patch);
	const FIntPoint Here(FMath::FloorToInt32(Eye.X / Patch), FMath::FloorToInt32(Eye.Y / Patch));
	for (int32 J = -Wide; J <= Wide; J++) for (int32 I = -Wide; I <= Wide; I++)
	{
		const FIntPoint At = Here + FIntPoint(I, J);
		const FPatch* const Known = Patches.Find(At);
		const double Away = AwayOf(At);
		const int32 Form = FormAt(Away, Known ? Known->Form : INDEX_NONE, Share);
		if (Form != INDEX_NONE && (!Known || Known->bStale || Known->Form != Form)) Due.Emplace(Away, At);
	}
	Due.Sort([](const TPair<double, FIntPoint>& A, const TPair<double, FIntPoint>& B) { return A.Key < B.Key; });
	for (int32 I = 0; I < FMath::Min(PerFrame, Due.Num()); I++)
	{
		const FIntPoint At = Due[I].Value;
		FPatch& One = Patches.FindOrAdd(At);
		const int32 Form = FormAt(Due[I].Key, One.Form, Share);
		const bool bSame = One.Form != INDEX_NONE && !One.bStale;
		One.Form = Form;
		One.bStale = false;
		UInstancedStaticMeshComponent* const Blades = One.Blades.Get();
		// Only closer or further than before: the same squares with another model.
		if (!bSame) Fill(One, At, Tile, Place, Models, Paint);
		else if (Blades) Blades->SetStaticMesh(Models[Form]);
	}
}

void FZoomiesLawn::Fill(FPatch& Patch_, const FIntPoint& At, AActor& Tile, const ZoomiesPlace::FPlace& Place, const TArray<UStaticMesh*>& Models, TFunctionRef<void(UStaticMeshComponent*)> Paint)
{
	TArray<FTransform> Places;
	for (int32 J = 0; J < Squares; J++) for (int32 I = 0; I < Squares; I++)
	{
		const uint32 Luck = HashCombineFast(GetTypeHash(At.X * Squares + I), GetTypeHash(At.Y * Squares + J)), More = MurmurFinalize32(Luck);
		double X = At.X * Patch + (I + .5) * Square, Y = At.Y * Patch + (J + .5) * Square;
		// Out of line, or the squares would show as rows. Beside paving they stay in place.
		const double AlongX = ((More & 1023) / 1023.0 - .5) * Square * .4, AlongY = ((More >> 10 & 1023) / 1023.0 - .5) * Square * .4;
		if (Grows((X + AlongX * 3.0) / 100.0, (Y + AlongY * 3.0) / -100.0, Place))
		{
			X += AlongX;
			Y += AlongY;
		}
		const double East = X / 100.0, North = Y / -100.0;
		if (!Grows(East, North, Place) || Bare.ContainsByPredicate([X, Y](const FVector& One) { return FMath::Square(One.X - X) + FMath::Square(One.Y - Y) < FMath::Square(One.Z); })) continue;
		const double Z = Place.DrawnAt(East, North), Rise = Place.DrawnAt(East + .25, North) - Z, Fall = Place.DrawnAt(East, North - .25) - Z;
		// It leans with the ground.
		const FQuat Lean = FQuat::FindBetweenNormals(FVector::UpVector, FVector(-Rise, -Fall, .25).GetSafeNormal());
		Places.Emplace(Lean * FQuat(FVector::UpVector, (Luck & 1023) / 1024.0 * UE_DOUBLE_TWO_PI), FVector(X, Y, Z * 100.0), FVector(1.0 + .25 * (More >> 20 & 255) / 255.0, 1.0 + .25 * (More >> 20 & 255) / 255.0, .75 + .5 * (Luck >> 12 & 255) / 255.0));
	}
	UInstancedStaticMeshComponent* Blades = Patch_.Blades.Get();
	if (Places.IsEmpty())
	{
		if (Blades)
		{
			Blades->ClearInstances();
			Idle.Add(Blades);
		}
		Patch_.Blades.Reset();
		return;
	}
	while (!Blades && !Idle.IsEmpty()) Blades = Idle.Pop().Get();
	if (Blades)
	{
		Blades->ClearInstances();
		Blades->SetStaticMesh(Models[Patch_.Form]);
	}
	else
	{
		Blades = NewObject<UInstancedStaticMeshComponent>(&Tile, NAME_None, RF_Transient);
		Blades->SetMobility(EComponentMobility::Movable);
		Blades->SetStaticMesh(Models[Patch_.Form]);
		Blades->SetupAttachment(Tile.GetRootComponent());
		Blades->SetCollisionEnabled(ECollisionEnabled::NoCollision);
		Blades->SetGenerateOverlapEvents(false);
		Blades->SetCanEverAffectNavigation(false);
		Blades->SetCastShadow(false);
		Blades->bAffectDynamicIndirectLighting = false;
		Paint(Blades);
		Blades->RegisterComponent();
		Tile.AddInstanceComponent(Blades);
	}
	Blades->SetCustomPrimitiveDataFloat(0, Faded);
	Blades->AddInstances(Places, false, false);
	Patch_.Blades = Blades;
}
