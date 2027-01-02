// Tests the sounds, the desk and the director without Unreal. Give a folder to also write a flight to it as WAV.
#include <chrono>
#include <cmath>
#include <cstdio>
#include <fstream>
#include <functional>
#include <iterator>
#include <string>

#include "Director.h"

using namespace zsound;

static int Failures = 0;
static void Check(bool bTrue, const std::string& What) {
	if (bTrue) return;
	++Failures;
	std::printf("FAILED: %s\n", What.c_str());
}

struct Tape {
	std::vector<float> Samples;
	double Rate;
	double Peak(double From, double To) const {
		double Most = 0;
		for (auto Index = static_cast<std::size_t>(From * Rate) * 2; Index < std::min(Samples.size(), static_cast<std::size_t>(To * Rate) * 2); ++Index) Most = std::max(Most, std::abs(static_cast<double>(Samples[Index])));
		return Most;
	}
	double Loud(double From, double To) const {
		double Sum = 0;
		const auto First = static_cast<std::size_t>(From * Rate) * 2, End = std::min(Samples.size(), static_cast<std::size_t>(To * Rate) * 2);
		for (auto Index = First; Index < End; ++Index) Sum += static_cast<double>(Samples[Index]) * static_cast<double>(Samples[Index]);
		return 10 * std::log10(Sum / static_cast<double>(End - First) + 1e-12);
	}
	/** The share of the sound above about 2 kHz. */
	double Bright(double From, double To) const {
		double High = 0, All = 1e-12, Low = 0;
		const double Follow = 1 - std::exp(-2 * 3.14159 * 2000 / Rate);
		for (auto Index = static_cast<std::size_t>(From * Rate) * 2; Index < static_cast<std::size_t>(To * Rate) * 2; Index += 2) {
			const double X = static_cast<double>(Samples[Index]);
			Low += (X - Low) * Follow;
			High += (X - Low) * (X - Low);
			All += X * X;
		}
		return High / All;
	}
};

using Script = std::function<bool(Director&, Desk&, Moment&, double)>; // false while paused

static Tape Fly(const std::shared_ptr<Library>& Noises, double Seconds, const Script& Play, double Rate = 48000, double Volume = 0.5) {
	Desk Out(Noises, Rate);
	Director Mind(7);
	Moment Now;
	Tape Result{{}, Rate};
	constexpr int Buffer = 1024;
	std::vector<float> Part(Buffer * 2);
	const double Step = Buffer / Rate;
	for (double Time = 0; Time < Seconds; Time += Step) {
		if (Play(Mind, Out, Now, Time)) Mind.Step(Out, Now, Step, Volume);
		else Mind.Pause(Out);
		Out.Render(Part.data(), Buffer);
		Result.Samples.insert(Result.Samples.end(), Part.begin(), Part.end());
	}
	return Result;
}

/** True once, when the time comes. */
static bool At(double Time, double When) { return Time >= When && Time < When + 1024.0 / 48000; }

static void Save(const Tape& What, const std::string& File) {
	std::ofstream Out(File, std::ios::binary);
	const auto Put = [&](std::uint32_t Value, int Width) { for (int I = 0; I < Width; ++I) Out.put(static_cast<char>(Value >> (8 * I))); };
	const auto Bytes = static_cast<std::uint32_t>(What.Samples.size() * 2);
	const auto PerSecond = static_cast<std::uint32_t>(What.Rate);
	Out << "RIFF"; Put(36 + Bytes, 4); Out << "WAVEfmt "; Put(16, 4); Put(1, 2); Put(2, 2); Put(PerSecond, 4); Put(PerSecond * 4, 4); Put(4, 2); Put(16, 2);
	Out << "data"; Put(Bytes, 4);
	for (const float Sample : What.Samples) Put(static_cast<std::uint32_t>(static_cast<int>(std::lround(Sample * 32767))), 2);
}

int main(int Count, char** Words) {
	const std::string Plugin = Words[1];
	auto Noises = std::make_shared<Library>();
	{
		Desk Early(Noises, 48000);
		float Part[128];
		Early.Turn(Dial::Master, 1, 0.01);
		Early.Render(Part, 64);
		Check(Part[0] == 0 && Part[127] == 0, "before the sounds are made there is silence");
	}
	for (int Index = 0; Index < 3; ++Index) {
		std::ifstream In(Plugin + "/Resources/Sounds/Scream" + std::to_string(Index + 1) + ".wav", std::ios::binary);
		const std::vector<char> Bytes((std::istreambuf_iterator<char>(In)), {});
		const auto* Data = reinterpret_cast<const std::uint8_t*>(Bytes.data());
		const auto Which = static_cast<Noise>(static_cast<int>(Noise::Scream1) + Index);
		Library Broken;
		Check(!Broken.Read(Which, Data, 0) && !Broken.Read(Which, Data, 40), "a cut-off file is refused");
		Check(Noises->Read(Which, Data, Bytes.size()), "the screams can be read");
	}
	const auto Started = std::chrono::steady_clock::now();
	Noises->Bake();
	std::printf("made the sounds in %.0f ms\n", std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - Started).count());

	for (int Index = 0; Index < NoiseCount; ++Index) {
		const Take& Sound = Noises->Get(static_cast<Noise>(Index));
		for (const auto* Side : {&Sound.Left, &Sound.Right}) {
			if (Side->empty()) continue;
			double Most = 0;
			for (const float Sample : *Side) Most = std::max(Most, std::abs(static_cast<double>(Sample)));
			const std::string Name = "sound " + std::to_string(Index);
			Check(Most > 0.15 && Most <= 1, Name + " has a sensible level, not " + std::to_string(Most));
			if (Index == 0) {
				double Step = 0;
				for (std::size_t I = 1; I < Side->size(); ++I) Step = std::max(Step, std::abs(static_cast<double>((*Side)[I] - (*Side)[I - 1])));
				Check(std::abs(static_cast<double>(Side->front() - Side->back())) <= Step, "the wind repeats without a step");
			} else {
				Check(std::abs(static_cast<double>(Side->front())) < 0.02 && std::abs(static_cast<double>(Side->back())) < 0.02, Name + " starts and ends in silence");
			}
		}
	}

	const auto Cruise = [&](double Speed) {
		return Fly(Noises, 4, [Speed](Director&, Desk&, Moment& Now, double) { Now.Speed = Speed; Now.Mach = Speed / 340; Now.SeaHeight = 500; Now.Clearance = 400; return true; });
	};
	// A sound that is missing stays silent, and a number gone wrong doesn't stay in the ears.
	{
		const auto Bare = std::make_shared<Library>();
		Bare->Bake();
		const Tape Nothing = Fly(Bare, 1, [](Director&, Desk& Out, Moment& Now, double) { Now.What = Doing::HeroLanding; Out.Play(Noise::Scream1, 1); return true; });
		Check(Nothing.Peak(0, 1) < 0.001, "a missing sound is silent");
		const Tape Odd = Fly(Noises, 6, [](Director& Mind, Desk& Out, Moment& Now, double T) {
			Now.What = Doing::Flight;
			Now.Speed = T > 1 && T < 2 ? std::nan("") : 160;
			Now.SeaHeight = 500;
			Now.Clearance = T > 1 && T < 2 ? INFINITY : 400;
			if (T > 1 && T < 1.1) { Mind.Hit(Out, std::nan(""), true); Mind.TakeOff(Out, std::nan(""), std::nan("")); Out.Play(Noise::Thud, 1, INFINITY); }
			return true;
		});
		Check(std::isfinite(Odd.Loud(0, 6)) && std::abs(Odd.Loud(4, 6) - Odd.Loud(0.5, 1)) < 6, "a bad number passes without harm");
	}

	double Before = -200;
	for (const double Speed : {0.0, 30.0, 80.0, 160.0, 320.0}) {
		const Tape Wind = Cruise(Speed);
		const double Loud = Wind.Loud(2, 4);
		std::printf("wind at %3.0f m/s: %.1f dB, highs %.2f\n", Speed, Loud, Wind.Bright(2, 4));
		Check(Loud > Before, "the wind grows with speed");
		Before = Loud;
	}
	Check(Cruise(400).Bright(2, 4) < Cruise(320).Bright(2, 4) * 0.7, "past Mach 1 the wind turns low");

	const Tape High = Fly(Noises, 4, [](Director& Mind, Desk& Out, Moment& Now, double Time) {
		Now.Speed = 900; Now.Mach = 2; Now.SeaHeight = 60000;
		if (At(Time, 2)) Mind.SonicBoom(Out);
		return true;
	});
	Check(High.Peak(2, 4) < 0.001, "space is silent");

	const Tape Crash = Fly(Noises, 5, [](Director& Mind, Desk& Out, Moment& Now, double Time) {
		Now.Speed = 300; Now.Mach = 0.95; Now.Clearance = 30;
		if (At(Time, 1)) for (int I = 0; I < 60; ++I) { Mind.HeroLanding(Out, 1); Mind.SonicBoom(Out); Mind.Splash(Out, 1); Mind.Hit(Out, 1, true); }
		return true;
	}, 48000, 1);
	Check(Crash.Peak(0, 5) <= 0.895, "a hundred sounds at once don't clip: " + std::to_string(Crash.Peak(0, 5)));

	const Tape Paused = Fly(Noises, 6, [](Director& Mind, Desk& Out, Moment& Now, double Time) {
		Now.Speed = 200; Now.Mach = 0.6; Now.SeaHeight = 100; Now.Clearance = 90;
		if (At(Time, 1)) Mind.SonicBoom(Out);
		return Time < 1.3 || Time > 4;
	});
	Check(Paused.Peak(1.75, 3.95) == 0, "a pause is silent");
	Check(Paused.Loud(4.1, 4.6) > -40, "sound comes back after a pause");
	Check(std::abs(Paused.Peak(1.05, 1.3)) > 0.2, "the boom was loud before the pause");

	const Tape Moved = Fly(Noises, 6, [](Director& Mind, Desk& Out, Moment& Now, double Time) {
		const bool bLater = Time > 3;
		Now.Speed = bLater ? 0 : 200; Now.SeaHeight = bLater ? 4000 : 100;
		if (At(Time, 1)) Mind.SonicBoom(Out);
		return Time < 1.3 || bLater;
	});
	Check(Moved.Peak(3.3, 6) < 0.02, "a sound from another place does not go on after the pause");

	int Screams = 0;
	const Tape Fall = Fly(Noises, 6, [&](Director&, Desk& Out, Moment& Now, double Time) {
		Now.What = Doing::Fall; Now.bOpeningFall = true; Now.bWaiting = Time < 2; Now.Speed = Now.bWaiting ? 0 : (Time - 2) * 9.8; Now.SeaHeight = 1300; Now.Clearance = 1200;
		Screams = std::max(Screams, Out.VoicesPlaying());
		return true;
	});
	Check(Fall.Peak(0.5, 2) < 0.1 && Fall.Peak(2, 4) > 0.2 && Screams == 1, "he screams once, when the fall begins");

	const auto Dive = [&](Doing What) {
		return Fly(Noises, 3, [What](Director& Mind, Desk& Out, Moment& Now, double Time) { Now.What = What; if (At(Time, 1)) Mind.Splash(Out, 1); return true; });
	};
	Check(Dive(Doing::Underwater).Bright(1.2, 2) < Dive(Doing::Swimming).Bright(1.2, 2) * 0.3, "under water everything is dull");

	int Rolls = 0;
	Fly(Noises, 10, [&](Director& Mind, Desk& Out, Moment& Now, double) {
		Now.Speed = 500; Now.Mach = 1.5; Now.Clearance = 100;
		for (int I = 0; I < 5; ++I) { Mind.GroundShock(Out); Mind.Scuff(Out, 0.5); Mind.Hit(Out, 0.3, false); Mind.Shove(Out, 0.3); }
		Rolls = std::max(Rolls, Out.VoicesPlaying());
		return true;
	});
	Check(Rolls <= 16, "events that repeat don't pile up: " + std::to_string(Rolls));

	for (const double Rate : {44100.0, 96000.0}) {
		const Tape Other = Fly(Noises, 4, [](Director&, Desk&, Moment& Now, double) { Now.Speed = 160; Now.Mach = 0.47; Now.SeaHeight = 500; Now.Clearance = 400; return true; }, Rate);
		Check(std::abs(Other.Loud(2, 4) - Cruise(160).Loud(2, 4)) < 1.5, "it sounds the same on a sound card with another rate");
	}

	{ // His feet, as fast as he moves them in the picture.
		const auto Walk = [&](double Speed) {
			return Fly(Noises, 10, [Speed](Director&, Desk&, Moment& Now, double) { Now.What = Doing::Ground; Now.Speed = Speed; Now.Mach = Speed / 340; return true; });
		};
		const auto Every = [](const Tape& What) { // seconds between two steps
			const double Loudest = What.Peak(1, 10);
			double First = -1, Earlier = -1;
			int Steps = 0;
			for (double T = 1; T < 9.9; T += 0.01) {
				if (What.Peak(T, T + 0.01) < Loudest * 0.4 || (Earlier >= 0 && T - Earlier < 0.15)) continue;
				if (First < 0) First = T; else ++Steps;
				Earlier = T;
			}
			return Steps ? (Earlier - First) / Steps : 0;
		};
		for (const auto& [Speed, Time] : {std::pair(1.0, 0.836), {1.9, 0.46}, {3.2, 0.36}, {21.6, 0.217}}) {
			const double Found = Every(Walk(Speed));
			std::printf("at %.1f m/s a step every %.3f s\n", Speed, Found);
			Check(std::abs(Found - Time) < 0.02, "the steps keep the pace of his feet");
		}
		Check(Walk(1.9).Peak(1, 10) < Walk(3.2).Peak(1, 10) * 0.85, "a walk is softer than a jog");
	}

	// One flight with everything in it, for the ears and for timing.
	double WindSpeed = 0;
	const auto Then = std::chrono::steady_clock::now();
	const Tape Whole = Fly(Noises, 62, [&](Director& Mind, Desk& Out, Moment& Now, double T) {
		const double Old = WindSpeed;
		Now.bBoosting = Now.bOverWater = false; Now.Load = 1; Now.Canopy = 0; Now.bOpeningFall = false;
		if (T < 9) { Now.What = Doing::Fall; Now.bOpeningFall = true; WindSpeed = std::min(130.0, T * 16); Now.Clearance = 900 - T * 95; }
		else if (T < 12) { Now.What = T < 10.3 ? Doing::HeroLanding : Doing::Ground; WindSpeed = 0; Now.Clearance = 0; }
		else if (T < 16) { Now.What = Doing::Ground; WindSpeed = std::min(20.0, (T - 12) * 7); }
		else if (T < 30) { Now.What = Doing::Flight; Now.bBoosting = T < 26; WindSpeed = std::min(400.0, 20 + (T - 16) * 38); Now.Clearance = std::min(180.0, (T - 16) * 30); Now.Load = T > 26 && T < 28 ? 7 : 1; }
		else if (T < 36) { Now.What = Doing::Flight; WindSpeed = std::max(60.0, WindSpeed - 1.6); Now.Clearance = 1.2; Now.bOverWater = true; }
		else if (T < 40) { Now.What = Doing::Underwater; WindSpeed = 8; }
		else if (T < 43) { Now.What = Doing::Swimming; WindSpeed = 3; }
		else if (T < 50) { Now.What = Doing::Flight; WindSpeed = std::min(150.0, (T - 43) * 40); Now.Clearance = 200; }
		else { Now.What = Doing::Parachute; WindSpeed = 6; Now.Canopy = 1; Now.Clearance = 80; }
		Now.Speed = WindSpeed; Now.Mach = WindSpeed / 340; Now.SeaHeight = Now.Clearance + 20;
		if (Old < 340 && WindSpeed >= 340) Mind.SonicBoom(Out);
		if (WindSpeed > 347) Mind.GroundShock(Out);
		if (At(T, 9)) Mind.HeroLanding(Out, 1);
		if (At(T, 16)) Mind.TakeOff(Out, 21, 0.5);
		if (At(T, 36)) Mind.Splash(Out, 0.9);
		if (At(T, 43)) { Mind.Splash(Out, 0.4); Mind.TakeOff(Out, 20, 0.5); }
		if (At(T, 47)) Mind.Smash(Out, 0.8);
		if (At(T, 49)) Mind.Hit(Out, 0.9, true);
		if (At(T, 50)) Mind.ChuteOpen(Out);
		if (At(T, 57)) Mind.ChuteCut(Out);
		return T < 59;
	});
	const double Took = std::chrono::duration<double>(std::chrono::steady_clock::now() - Then).count();
	std::printf("sound for 62 s took %.2f s of one processor core: %.1f%%\n", Took, Took / 62 * 100);
	std::printf("fall %.1f, landing peak %.2f, boom peak %.2f, supersonic %.1f, skimming %.1f, under water %.1f, parachute %.1f dB\n",
		Whole.Loud(5, 9), Whole.Peak(9, 10), Whole.Peak(24, 26), Whole.Loud(27, 30), Whole.Loud(32, 36), Whole.Loud(38, 40), Whole.Loud(53, 57));
	if (Count > 2) Save(Whole, std::string(Words[2]) + "/flight.wav");

	std::printf(Failures ? "%d failed\n" : "all passed\n", Failures);
	return Failures ? 1 : 0;
}
