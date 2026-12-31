#pragma once

// Plain C++, also compiled by Tests/run.sh.

#include <cstdint>

/** Keys the game teaches while somebody flies. The numbers are remembered on disk: only add at the end. */
enum class EZoomiesHint : uint8_t
{
	None = 0,
	Laser,
	LaserBurn,
	TakeOff,
	Launch,
	Faster,
	UpDown,
	Stop,
	HeroLanding,
	Parachute,
	Splash,
	Place,
	Help,
	Count
};

/** What is going on right now. */
struct FZoomiesHintMoment
{
	/** The first fall can't be steered, and while a screen is open nobody reads hints. */
	bool bInControl = false;
	bool bOnFoot = false;
	bool bInAir = false;
	bool bInWater = false;
	bool bWearsParachute = false;
	bool bParachuteOpen = false;
	bool bLaserWantsHint = false;
	bool bLaserOn = false;
	double Speed = 0.0;    // metres a second
	double Altitude = 0.0; // metres above the ground
};

/** Decides which key to teach: one at a time, when it helps, and never again once it was used. */
class FZoomiesHintCoach
{
public:
	static constexpr double ShowFor = 8.0;
	static constexpr double Pause = 5.0;
	static constexpr int MostTimes = 3;

	uint32_t GetLearned() const { return Learned; }
	void SetLearned(uint32_t Bits) { Learned = Bits; }
	bool Knows(EZoomiesHint Hint) const { return (Learned & Bit(Hint)) != 0; }

	/** Call when the player does it, whether or not the hint is showing. */
	void Used(EZoomiesHint Hint)
	{
		Learned |= Bit(Hint);
		if (Showing == Hint) Hide();
	}

	/** Starts teaching from the beginning. */
	void Forget()
	{
		Learned = 0;
		for (int& Times : Shown) Times = 0;
	}

	EZoomiesHint Tick(double Seconds, const FZoomiesHintMoment& Now)
	{
		if (!Now.bInControl) { Showing = EZoomiesHint::None; Rest = 1.5; Steady = 0.0; return Showing; }
		if (Now.bInAir != bWasInAir || Now.bInWater != bWasInWater) Steady = 0.0;
		bWasInAir = Now.bInAir;
		bWasInWater = Now.bInWater;
		Steady += Seconds;
		Rest -= Seconds;
		SinceHelp += Seconds;

		if (Showing != EZoomiesHint::None)
		{
			Left -= Seconds;
			if (Left <= 0.0 || !Fits(Showing, Now)) Hide();
		}
		// The laser knows best when there is something to burn, and may cut in.
		const bool bUrgent = Showing != EZoomiesHint::Laser && Showing != EZoomiesHint::LaserBurn
			&& (Open(EZoomiesHint::LaserBurn, Now) || (Open(EZoomiesHint::Laser, Now) && Rest <= 0.0));
		if ((Showing == EZoomiesHint::None && Rest <= 0.0) || bUrgent)
		{
			for (int Index = 1; Index < int(EZoomiesHint::Count); ++Index)
			{
				const EZoomiesHint Hint = EZoomiesHint(Index);
				if (!Open(Hint, Now)) continue;
				Showing = Hint;
				Left = ShowFor;
				++Shown[Index];
				// Reading it once is all there is to learn from this one.
				if (Hint == EZoomiesHint::LaserBurn) { Learned |= Bit(Hint); Left = 4.0; }
				if (Hint == EZoomiesHint::Help) SinceHelp = 0.0;
				break;
			}
		}
		return Showing;
	}

private:
	static uint32_t Bit(EZoomiesHint Hint) { return 1u << uint32_t(Hint); }
	bool Open(EZoomiesHint Hint, const FZoomiesHintMoment& Now) const
	{
		return !Knows(Hint) && Shown[int(Hint)] < MostTimes && Fits(Hint, Now) && Ready(Hint, Now);
	}

	/** Worth reading at this moment. */
	static bool Fits(EZoomiesHint Hint, const FZoomiesHintMoment& Now)
	{
		const bool bFree = !Now.bParachuteOpen;
		switch (Hint)
		{
		case EZoomiesHint::Laser: return Now.bLaserWantsHint && !Now.bLaserOn;
		case EZoomiesHint::LaserBurn: return Now.bLaserOn;
		case EZoomiesHint::TakeOff: return Now.bOnFoot;
		case EZoomiesHint::Launch: return Now.bOnFoot;
		case EZoomiesHint::Faster: return Now.bInAir && bFree;
		case EZoomiesHint::UpDown: return Now.bInAir && bFree;
		case EZoomiesHint::Stop: return Now.bInAir && bFree && Now.Speed > 25.0;
		case EZoomiesHint::HeroLanding: return Now.bInAir && bFree && Now.Altitude > 40.0;
		case EZoomiesHint::Parachute: return Now.bInAir && Now.bWearsParachute && bFree && Now.Altitude > 60.0;
		case EZoomiesHint::Splash: return Now.bInWater;
		case EZoomiesHint::Place: return Now.bInAir || Now.bOnFoot;
		case EZoomiesHint::Help: return true;
		default: return false;
		}
	}

	/** And the right moment to begin, in the order somebody needs them. */
	bool Ready(EZoomiesHint Hint, const FZoomiesHintMoment& Now) const
	{
		switch (Hint)
		{
		case EZoomiesHint::TakeOff: return Steady > 2.0;
		case EZoomiesHint::Launch: return Knows(EZoomiesHint::TakeOff) && Steady > 6.0;
		case EZoomiesHint::Faster: return Steady > 2.0 && Now.Speed > 5.0;
		case EZoomiesHint::UpDown: return Steady > 6.0;
		case EZoomiesHint::Stop: return Knows(EZoomiesHint::Faster) && Steady > 10.0;
		case EZoomiesHint::HeroLanding: return Steady > 12.0 && Now.Speed < 80.0;
		case EZoomiesHint::Parachute: return Steady > 3.0;
		case EZoomiesHint::Splash: return Steady > 1.0;
		case EZoomiesHint::Place: return Steady > 45.0;
		case EZoomiesHint::Help: return Steady > 20.0 && SinceHelp > 180.0;
		default: return true;
		}
	}

	void Hide() { Showing = EZoomiesHint::None; Rest = Pause; }

	uint32_t Learned = 0;
	int Shown[int(EZoomiesHint::Count)] = {};
	EZoomiesHint Showing = EZoomiesHint::None;
	double Left = 0.0;
	double Rest = 1.5;
	double Steady = 0.0;
	double SinceHelp = 1000.0;
	bool bWasInAir = false;
	bool bWasInWater = false;
};
