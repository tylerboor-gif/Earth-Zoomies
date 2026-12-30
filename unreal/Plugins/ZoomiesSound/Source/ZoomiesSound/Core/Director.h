#pragma once
// Decides what flying sounds like: turns what he does into dials and sounds for the desk.
// Plain C++, no Unreal. Speeds in metres a second, strengths from 0 to 1.
#include <random>

#include "Desk.h"

namespace zsound {

enum class Doing { Ground, Fall, Flight, Parachute, HeroLanding, Knockback, Skipping, Underwater, Swimming };

struct Moment {
	Doing What = Doing::Flight;
	double Speed = 0;
	double Mach = 0;
	double Clearance = 1e9; // metres to whatever is below
	double SeaHeight = 0;   // metres above the sea
	double Load = 1;        // the g he feels
	double Canopy = 0;      // the parachute, 0 to 1
	bool bBoosting = false;
	bool bOverWater = false;
	bool bOpeningFall = false;
	bool bWaiting = false;  // held in the air until the ground has loaded
};

class Director {
public:
	explicit Director(unsigned Seed) : Dice(Seed) {}

	/** Once a frame while the game runs. */
	void Step(Desk& Out, const Moment& Now, double Seconds, double Volume);
	/** Instead of Step while it is paused. The sounds stop where they are and go on after it. */
	void Pause(Desk& Out);

	void TakeOff(Desk& Out, double Speed, double Strength);
	void Touchdown(Desk& Out, double Strength);
	void HeroLanding(Desk& Out, double Strength);
	void Scuff(Desk& Out, double Strength);
	/** He hit something solid; bThrown if it threw him back. */
	void Hit(Desk& Out, double Strength, bool bThrown);
	void Smash(Desk& Out, double Strength);
	/** He knocked something loose aside. */
	void Shove(Desk& Out, double Strength);
	void Splash(Desk& Out, double Strength);
	void ChuteOpen(Desk& Out);
	void ChuteCut(Desk& Out);
	void SonicBoom(Desk& Out);
	void Surge(Desk& Out);
	/** The cone of his boom reached the ground below. */
	void GroundShock(Desk& Out);

private:
	double Chance(double From, double To) { return std::uniform_real_distribution<double>(From, To)(Dice); }
	/** True at most once in this many seconds. */
	bool Again(double& Last, double Gap);

	std::mt19937 Dice;
	Moment Last;
	double Clock = 100;
	double Air = 1;
	double Push = 0;
	double Stride = 0;
	double LastScream = 0, LastScuff = 0, LastHit = 0, LastShove = 0, LastShock = 0, LastSplash = 0;
	int Screams = 0;
	bool bPaused = true, bScreamDue = false;
};

} // namespace zsound
