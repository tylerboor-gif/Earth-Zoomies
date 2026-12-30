#pragma once
// The mixing desk: wind, water and single sounds become two channels for the sound card.
// The game's thread turns the dials and starts sounds, the sound thread calls Render. Nothing here
// waits or asks for memory, so neither can hold up the other. Plain C++, no Unreal.
#include <array>
#include <atomic>
#include <cstdint>
#include <memory>

#include "Noises.h"

namespace zsound {

enum class Dial {
	Master, // the player's volume; at 0 the desk fades out and then stands still, sounds included
	Muffle, // where the highs of everything are cut, in hertz
	Tone,   // how bright the wind is, in hertz
	Wind,   // how loud the wind is
	Hiss,   // the pitch of the fast air past his ears, in hertz
	Rush,   // and how loud that is
	Water,  // water rushing under or around him
	Count
};

class Desk {
public:
	Desk(std::shared_ptr<const Library> Noises, double OutputRate);

	// From the game's thread.
	/** Slides a dial to a value; it covers two thirds of the way in this many seconds. */
	void Turn(Dial Which, double Value, double Seconds);
	/** Starts a sound this many seconds from now. A speed of 2 is an octave higher. */
	void Play(Noise Which, double Gain, double Delay = 0, double Speed = 1);
	/** The boom takes the wind away for a heartbeat, and it swells back. */
	void Hush(double Seconds);
	/** Fades out everything that was started. */
	void Clear();

	// From the sound thread.
	/** Writes left and right in turn. */
	void Render(float* Out, int Frames);
	int VoicesPlaying() const { return Playing; }

private:
	static constexpr int DialCount = static_cast<int>(Dial::Count);
	static constexpr int MostVoices = 28;
	static constexpr int Waiting = 64; // a power of two
	static constexpr int Block = 32;
	static constexpr int Ahead = 96;   // samples the limiter looks ahead

	struct Order {
		enum { Start, Quieten, Drop } What;
		Noise Which;
		float Gain, Delay, Speed;
	};
	struct Voice {
		const Take* Sound = nullptr;
		double At = 0, Speed = 1, Gain = 0, Fade = 1;
		std::int64_t Delay = 0;
		bool bLeaving = false;
	};
	/** A second-order filter for two channels. */
	struct Filter {
		double B0 = 1, B1 = 0, B2 = 0, A1 = 0, A2 = 0;
		double Z1[2] = {}, Z2[2] = {};
		void LowPass(double Hertz, double Q, double PerSecond);
		void BandPass(double Hertz, double Q, double PerSecond);
		double operator()(int Side, double In);
	};
	/** Turns down just before a peak arrives, so that the sum never clips. */
	struct Limiter {
		std::array<std::array<float, 2>, Ahead> Late{};
		std::array<double, Ahead> Gains;
		double Held = 1, Sum = Ahead;
		int Count = 0, At = 0;
		double Release = 0;
		Limiter() { Gains.fill(1); }
		void operator()(double& Left, double& Right);
	};

	void Send(const Order& New);
	void Obey();
	double Glide(Dial Which, double Seconds);

	std::shared_ptr<const Library> Noises;
	const double OutRate;

	std::array<std::atomic<float>, DialCount> Wanted, Pace;
	std::array<Order, Waiting> Orders;
	std::atomic<std::uint32_t> Written{0}, Taken{0};

	// All below belongs to the sound thread.
	std::array<double, DialCount> Now{};
	std::array<Voice, MostVoices> Voices;
	std::atomic<int> Playing{0};
	double WindAt = 0, Gust[2] = {};
	double HushLeft = 0, Hushed = 1;
	Filter WindFilter, RushFilter, WaterFilter, Ears;
	Limiter Limit;
};

} // namespace zsound
