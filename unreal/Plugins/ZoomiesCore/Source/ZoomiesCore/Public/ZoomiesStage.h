#pragma once

#include "CoreMinimal.h"
#include "Subsystems/WorldSubsystem.h"

#include "ZoomiesStage.generated.h"

enum class EZoomiesStage : uint8
{
	/** The welcome screen, with the Earth behind it. */
	Space,
	/** On the way to a place, from the welcome screen or out of a flight. The place loads meanwhile. */
	Travel,
	/** The first fall. In first person, and only a parachute he wears can break it. */
	Fall,
	/** He flies, walks, swims: the player decides. */
	Free,
};

/** A place to go to. */
struct FZoomiesSpot
{
	/** None for a place that the player typed. */
	FName Id;
	FText Title;
	/** One line below the title. */
	FText Line;
	double Lon = 0.0;
	double Lat = 0.0;
	/** Degrees clockwise from north: where he looks when he arrives. */
	double Heading = 0.0;
	/** Has a button of its own on the welcome screen, larger than the others. */
	bool bFeatured = false;
	/** A picture for that button: a full path, or empty. */
	FString Picture;
};

/** A piece of the Earth that one part of the game builds by itself. Homes, streets and trees leave it alone. */
struct FZoomiesClaim
{
	FName Id;
	/** X longitude, Y latitude, in degrees. Goes round once; the last corner isn't the first again. */
	TArray<FVector2D> Corners;
	/** Homes and streets lay no ground there either. Only for a part that lays ground of its own. */
	bool bGround = false;
	/** With bGround: the part's ground is there, and the globe's is cut away for it. Until then the globe's stays. See SetStanding. */
	bool bStands = false;
	/**
	 * With bGround: points along the border where ordinary land begins, with the height of the part's ground there. X longitude, Y latitude,
	 * Z metres above the sea. The ordinary land bends to them, so that nobody has to know what lies beside it.
	 */
	TArray<FVector> Edge;

	bool Holds(double Lon, double Lat) const;
};

DECLARE_MULTICAST_DELEGATE_TwoParams(FZoomiesStageChanged, EZoomiesStage /*Old*/, EZoomiesStage /*New*/);
DECLARE_MULTICAST_DELEGATE_OneParam(FZoomiesTripBegun, const FZoomiesSpot&);
DECLARE_MULTICAST_DELEGATE_TwoParams(FZoomiesSaid, const FText&, float /*Seconds*/);

/**
 * What the game is doing, for every part that has to know: the screens, the music, the flight, the ground.
 *
 * Any part may ask to Go somewhere. ZoomiesTrip in the game itself takes him there and tells the stages,
 * and the flyer tells when the first fall is over.
 */
UCLASS()
class ZOOMIESCORE_API UZoomiesStage : public UWorldSubsystem
{
	GENERATED_BODY()

public:
	/** Null where there is no world. */
	static UZoomiesStage* Get(const UObject* WorldContext);

	EZoomiesStage GetStage() const { return Stage; }
	void Enter(EZoomiesStage New);
	FZoomiesStageChanged OnStage;

	// Places to go to. A part adds its own in its subsystem's or actor's BeginPlay.
	void AddSpot(const FZoomiesSpot& Spot);
	const TArray<FZoomiesSpot>& GetSpots() const { return Spots; }
	FSimpleMulticastDelegate OnSpots;

	/** Takes him there, out of a flight or from the welcome screen. A second one replaces the first. */
	void Go(const FZoomiesSpot& Spot);
	/** Told at once when someone asked to go: the moment to load what belongs to that place. */
	FZoomiesTripBegun OnTrip;
	/** Where he is going, or where he went last. */
	const FZoomiesSpot& GetTrip() const { return Trip; }

	/**
	 * A part that isn't ready for his arrival holds the trip, and lets go when it is. The trip doesn't wait for ever.
	 * All holds end when a new trip begins, before OnTrip.
	 */
	void Hold(FName Part) { Holds.Add(Part); }
	void LetGo(FName Part) { Holds.Remove(Part); }
	bool IsHeld() const { return !Holds.IsEmpty(); }
	const TSet<FName>& GetHolds() const { return Holds; }

	/** 0 to 1 along the trip, and a few words for the player about it. */
	void SetProgress(double Done, const FText& Words);
	double GetProgress() const { return Progress; }
	const FText& GetWords() const { return ProgressWords; }

	/** The drawn globe of the welcome screen has gone, and the real Earth shows. */
	bool bGlobeGone = false;

	/** A piece of the Earth of its own. Claim it before the place is loaded, best as soon as play begins. */
	void Claim(const FZoomiesClaim& New);
	/** Many changes with a single OnClaims: New is claimed, or claimed with other borders, and Gone is given back to homes and streets. What stands goes on standing. */
	void Reclaim(const TArray<FZoomiesClaim>& New, const TArray<FName>& Gone);
	const TArray<FZoomiesClaim>& GetClaims() const { return Claims; }
	/** Null where nobody has claimed anything. */
	const FZoomiesClaim* FindClaim(double Lon, double Lat) const;
	FSimpleMulticastDelegate OnClaims;
	/** What was claimed with bGround has come, or is about to go. */
	void SetStanding(FName Id, bool bStands);
	FSimpleMulticastDelegate OnStanding;

	/** Shows the player a line for a while. The screens draw it. */
	void Say(const FText& Words, float Seconds = 3.0f) { OnSaid.Broadcast(Words, Seconds); }
	FZoomiesSaid OnSaid;

private:
	EZoomiesStage Stage = EZoomiesStage::Space;
	TArray<FZoomiesSpot> Spots;
	TArray<FZoomiesClaim> Claims;
	FZoomiesSpot Trip;
	TSet<FName> Holds;
	double Progress = 0.0;
	FText ProgressWords;
};
