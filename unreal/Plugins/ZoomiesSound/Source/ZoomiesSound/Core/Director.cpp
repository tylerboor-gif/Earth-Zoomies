#include "Director.h"

#include <algorithm>
#include <cmath>

namespace zsound {
namespace {

constexpr double SoundSpeed = 340;
constexpr double WalkSpeed = 1.9, JogSpeed = 3.2; // metres a second, as in ZoomiesFlight
constexpr double OpenEars = 20000, UnderWater = 700; // hertz

double Ease(double Start, double End, double Value) {
	const double T = std::clamp((Value - Start) / (End - Start), 0.0, 1.0);
	return T * T * (3 - 2 * T);
}

double Lerp(double From, double To, double Share) { return From + (To - From) * Share; }

/** Seconds between two footfalls. The pace is that of the runner's own moves in ZoomiesFlyer. */
double StepTime(double Speed) {
	if (Speed < WalkSpeed) return 0.46 / std::max(Speed / WalkSpeed, 0.55);
	if (Speed < JogSpeed) return Lerp(0.46, 0.36, (Speed - WalkSpeed) / (JogSpeed - WalkSpeed));
	if (Speed < 5.2) return Lerp(0.36, 0.283, (Speed - JogSpeed) / (5.2 - JogSpeed));
	if (Speed < 21.6) return Lerp(0.283, 0.217, (Speed - 5.2) / 16.4);
	return 0.217 / std::min(Speed / 21.6, 1.3);
}

} // namespace

bool Director::Again(double& Time, double Gap) {
	if (Clock - Time < Gap) return false;
	Time = Clock;
	return true;
}

void Director::Pause(Desk& Out) {
	bPaused = true;
	Out.Turn(Dial::Master, 0, 0.035);
}

void Director::Step(Desk& Out, const Moment& Now, double Seconds, double Volume) {
	// One bad number would otherwise be remembered in everything that slides.
	for (const double Each : {Now.Speed, Now.Mach, Now.Clearance, Now.SeaHeight, Now.Load, Now.Canopy, Seconds, Volume}) {
		if (!std::isfinite(Each)) return;
	}
	Clock += Seconds;
	if (bPaused) {
		bPaused = false;
		// Put somewhere else in the meantime, so what was still ringing belongs to another place.
		const bool bMoved = std::abs(Now.SeaHeight - Last.SeaHeight) > 20 + Last.Speed * 0.2 || std::abs(Now.Speed - Last.Speed) > 30;
		if (bMoved) {
			Out.Clear();
			Last = Now;
			Last.bOpeningFall = false;
		}
	}

	const bool bUnder = Now.What == Doing::Underwater, bAfloat = Now.What == Doing::Swimming;
	const bool bAloft = Now.What == Doing::Fall || Now.What == Doing::Flight || Now.What == Doing::Parachute || Now.What == Doing::Skipping;
	const bool bHeld = Now.What == Doing::HeroLanding || Now.What == Doing::Knockback;

	// Thin air carries little sound, and space none.
	Air = std::exp(-std::max(0.0, Now.SeaHeight - 8000) / 24500) * std::clamp((45000 - Now.SeaHeight) / 9000, 0.0, 1.0);

	const double Gain = Seconds > 1e-4 ? (Now.Speed - Last.Speed) / Seconds : 0;
	const double Thrust = bAloft && !bUnder ? std::clamp(Gain / 115, Now.bBoosting ? 0.24 : 0, 1.0) : 0;
	Push += (Thrust - Push) * (1 - std::exp(-Seconds * (Thrust > Push ? 6.5 : 2.9)));

	const double Flow = bUnder || bAfloat || bHeld ? 0 : 1 - std::exp(-std::max(0.0, Now.Speed - 13) / 205);
	const double Past = bAloft ? std::clamp((Now.Mach - 0.55) / 5.4, 0.0, 1.0) : 0;
	// Past Mach 1 he leaves his own noise behind, so the roar turns low and close.
	const double Close = Lerp(1, 0.36, bAloft ? Ease(0.99, 1.12, Now.Mach) : 0);
	// A hard turn tears at the air, and so do walls and streets close by.
	const double Tear = Flow * 0.30 * Ease(2, 9, Now.Load);
	const double Near = Flow * std::exp(-std::max(0.0, Now.Clearance) / 14);
	const double Rough = Now.bOpeningFall && Now.What == Doing::Fall && !Now.bWaiting ? 0.18 + 0.1 * std::sin(Clock * 14) : 0;
	const double Surging = Push + Tear + Near * 0.35 + Rough;
	const double Breeze = bAloft ? 0.022 + 0.05 * Now.Canopy : 0;

	Out.Turn(Dial::Master, Volume, 0.05);
	Out.Turn(Dial::Muffle, bUnder ? UnderWater : OpenEars, bUnder ? 0.10 : 0.14);
	Out.Turn(Dial::Tone, (190 + Flow * 2650 + Surging * 1350 + Past * 900) * Close, 0.14);
	Out.Turn(Dial::Wind, (Breeze + Flow * 0.34 + Surging * 0.18 + Past * 0.10) * Air, 0.14);
	// The hiss of fast air past the ears comes in late and rises in pitch with speed.
	Out.Turn(Dial::Hiss, 1300 + Flow * 2300, 0.2);
	Out.Turn(Dial::Rush, Flow * Flow * 0.30 * Close * Air, 0.14);
	const double Skim = Now.bOverWater && bAloft ? 1 - Ease(0.8, 5, Now.Clearance) : 0;
	const double Wet = bUnder ? 0.5 : bAfloat ? 0.10 + 0.25 * Ease(1, 14, Now.Speed) : Skim * (0.22 + 0.5 * std::min(1.0, Now.Speed / 60));
	Out.Turn(Dial::Water, Wet * (1 - Flow * 0.6), 0.32);

	// The opening fall begins with the famous scream, as soon as he really falls.
	if (Now.bOpeningFall && !Last.bOpeningFall) bScreamDue = true;
	if (!Now.bOpeningFall || Now.What != Doing::Fall) bScreamDue = false;
	if (bScreamDue && !Now.bWaiting && Now.Speed > 3 && Again(LastScream, 3.2)) {
		bScreamDue = false;
		Out.Play(static_cast<Noise>(static_cast<int>(Noise::Scream1) + Screams++ % 3), 0.7);
	}

	if (Now.What == Doing::Ground && Now.Speed > 0.4) {
		Stride += Seconds / StepTime(Now.Speed);
		if (Stride >= 1) {
			Stride = std::fmod(Stride, 1.0);
			const double Weight = std::clamp(Now.Speed / 14, 0.15, 1.0);
			// A walk sets the foot down softly: quieter, and with less of a click.
			const double Calm = 1 - Ease(WalkSpeed, JogSpeed, Now.Speed);
			Out.Play(Noise::Thud, 0.03 + Weight * 0.11 - Calm * 0.014, 0, 2.3 + Chance(0, 0.35) - Weight * 0.5 - Calm * 0.5);
		}
	} else {
		Stride = 0.6; // the first step comes soon
	}
	Last = Now;
}

void Director::TakeOff(Desk& Out, double Speed, double Strength) {
	if (Strength > 0.12) Out.Play(Noise::Thud, 0.10 + Strength * 0.25, 0, 1.25);
	Out.Play(Noise::Whoosh, (0.10 + Strength * 0.55) * std::min(1.0, 0.5 + Speed / 60), 0, Chance(0.92, 1.08));
}

void Director::Touchdown(Desk& Out, double Strength) {
	Out.Play(Noise::Thud, 0.10 + Strength * 0.45, 0, 1.55 - Strength * 0.4);
}

void Director::HeroLanding(Desk& Out, double Strength) {
	Out.Play(Noise::Thud, 0.55 + Strength * 0.45, 0, 0.68);
	Out.Play(Noise::Boom, 0.25 + Strength * 0.6, 0.01, 0.85);
	Out.Hush(0.2);
}

void Director::Scuff(Desk& Out, double Strength) {
	if (Again(LastScuff, 0.13)) Out.Play(Noise::Thud, 0.10 + Strength * 0.22, 0, Chance(1.4, 1.8));
}

void Director::Hit(Desk& Out, double Strength, bool bThrown) {
	if (!bThrown && !Again(LastHit, 0.25)) return;
	LastHit = Clock;
	Out.Play(Noise::Thud, 0.26 + Strength * 0.64, 0, (1.12 - Strength * 0.22) * Chance(0.96, 1.04));
	if (bThrown) {
		Out.Play(Noise::Thud, Strength * 0.34, 0.18, 1.12);
		Out.Play(Noise::Thud, Strength * 0.2, 0.36, 1.35);
	}
	if (bThrown || Strength >= 0.56) Out.Play(Noise::Oof, 0.76 + Strength * 0.22, 0.045, 0.99 - Strength * 0.045);
}

void Director::Smash(Desk& Out, double Strength) {
	// Falling walls and glass come from ZoomiesLaser, which breaks them. This is the blow itself.
	if (!Again(LastHit, 0.12)) return;
	Out.Play(Noise::Thud, 0.45 + Strength * 0.5, 0, 0.82 * Chance(0.95, 1.05));
	Out.Play(Noise::Rumble, 0.15 + Strength * 0.3, 0.02, 1.3);
}

void Director::Shove(Desk& Out, double Strength) {
	if (Strength < 0.03 || !Again(LastShove, 0.12)) return;
	Out.Play(Noise::Thud, 0.10 + Strength * 0.6, 0, Chance(1.15, 1.45) - Strength * 0.3);
}

void Director::Splash(Desk& Out, double Strength) {
	if (!Again(LastSplash, 0.08)) return;
	Out.Play(Noise::Splash, 0.10 + Strength * 0.9, 0, (1.42 - Strength * 0.62) * Chance(0.95, 1.05));
}

void Director::ChuteOpen(Desk& Out) {
	Out.Play(Noise::ChuteOpen, 0.6, 0, Chance(0.94, 1.04));
}

void Director::ChuteCut(Desk& Out) {
	Out.Play(Noise::ChuteCut, 0.6);
}

void Director::SonicBoom(Desk& Out) {
	if (Air < 0.05) return;
	// The wind drops away for a heartbeat, then the crack lands.
	Out.Hush(0.34);
	Out.Play(Noise::Boom, 1.1 * Air, 0.07);
	// Then the ground gives it back: soon and hard when he is low, late and soft when he is high.
	const double Back = 2 * Last.Clearance / SoundSpeed;
	if (Back > 0.15 && Back < 6) Out.Play(Noise::Rumble, 0.6 * Air / (1 + Last.Clearance / 500), 0.07 + Back, 1 / (1 + Back * 0.05));
}

void Director::Surge(Desk& Out) {
	Out.Play(Noise::Surge, 0.9 * Air);
}

void Director::GroundShock(Desk& Out) {
	// One long roll of thunder behind him rather than a drum: each roll overlaps the next.
	if (!Again(LastShock, 0.9)) return;
	Out.Play(Noise::Rumble, 0.22 * Air / (1 + Last.Clearance / 600), Chance(0.1, 0.4), Chance(0.8, 1.05));
}

} // namespace zsound
