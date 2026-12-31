#include "Desk.h"

#include <algorithm>
#include <cmath>

namespace zsound {
namespace {

constexpr double Tau = 6.283185307179586;
constexpr double Ceiling = 0.89; // one decibel below full
constexpr double Silence = 0.0002;
constexpr double OpenAir = 19000; // no filter at all above this

/** Between the samples, along a smooth curve through four of them. */
double Between(const std::vector<float>& Samples, double At, bool bLoop) {
	const auto Count = static_cast<std::ptrdiff_t>(Samples.size());
	const auto Whole = static_cast<std::ptrdiff_t>(At);
	const auto Sample = [&](std::ptrdiff_t Index) -> double {
		if (bLoop) Index = (Index + Count) % Count;
		return Index >= 0 && Index < Count ? Samples[static_cast<std::size_t>(Index)] : 0;
	};
	const double T = At - static_cast<double>(Whole);
	const double A = Sample(Whole - 1), B = Sample(Whole), C = Sample(Whole + 1), D = Sample(Whole + 2);
	return B + 0.5 * T * (C - A + T * (2 * A - 5 * B + 4 * C - D + T * (3 * (B - C) + D - A)));
}

} // namespace

void Desk::Filter::LowPass(double Hertz, double Q, double PerSecond) {
	const double W = Tau * std::min(Hertz, PerSecond * 0.45) / PerSecond, Alpha = std::sin(W) / (2 * Q), A0 = 1 + Alpha;
	B1 = (1 - std::cos(W)) / A0;
	B0 = B2 = B1 / 2;
	A1 = -2 * std::cos(W) / A0;
	A2 = (1 - Alpha) / A0;
}

void Desk::Filter::BandPass(double Hertz, double Q, double PerSecond) {
	const double W = Tau * std::min(Hertz, PerSecond * 0.45) / PerSecond, Alpha = std::sin(W) / (2 * Q), A0 = 1 + Alpha;
	B0 = Alpha / A0;
	B1 = 0;
	B2 = -B0;
	A1 = -2 * std::cos(W) / A0;
	A2 = (1 - Alpha) / A0;
}

double Desk::Filter::operator()(int Side, double In) {
	const double Out = B0 * In + Z1[Side];
	Z1[Side] = B1 * In - A1 * Out + Z2[Side];
	Z2[Side] = B2 * In - A2 * Out;
	return Out;
}

void Desk::Limiter::operator()(double& Left, double& Right) {
	const double Peak = std::max(std::abs(Left), std::abs(Right));
	const double Needed = Peak > Ceiling ? Ceiling / Peak : 1;
	if (Needed < 1) {
		Held = std::min(Held, Needed);
		Count = Ahead;
	} else if (Count > 0) {
		--Count;
	} else {
		Held += (1 - Held) * Release;
	}
	// The average of the last gains reaches the lowest one exactly when its peak comes out.
	Sum += Held - Gains[static_cast<std::size_t>(At)];
	Gains[static_cast<std::size_t>(At)] = Held;
	auto& Slot = Late[static_cast<std::size_t>(At)];
	At = (At + 1) % Ahead;
	const double Gain = Sum / Ahead;
	const double OutLeft = Slot[0] * Gain, OutRight = Slot[1] * Gain;
	Slot = {static_cast<float>(Left), static_cast<float>(Right)};
	Left = std::clamp(OutLeft, -1.0, 1.0);
	Right = std::clamp(OutRight, -1.0, 1.0);
}

Desk::Desk(std::shared_ptr<const Library> InNoises, double OutputRate) : Noises(std::move(InNoises)), OutRate(OutputRate) {
	constexpr float Start[DialCount] = {0, 20000, 190, 0, 1300, 0, 0};
	for (int Index = 0; Index < DialCount; ++Index) {
		const auto Slot = static_cast<std::size_t>(Index);
		Wanted[Slot] = Start[Index];
		Pace[Slot] = 0.1f;
		Now[Slot] = Start[Index];
	}
	WaterFilter.BandPass(1370, 0.6, OutRate);
	Limit.Release = 1 - std::exp(-1 / (0.18 * OutRate));
}

void Desk::Turn(Dial Which, double Value, double Seconds) {
	if (!std::isfinite(Value) || !std::isfinite(Seconds)) return; // it would stay in the filters for good
	const auto Slot = static_cast<std::size_t>(Which);
	Pace[Slot].store(static_cast<float>(Seconds), std::memory_order_relaxed);
	Wanted[Slot].store(static_cast<float>(Value), std::memory_order_relaxed);
}

void Desk::Send(const Order& New) {
	const std::uint32_t At = Written.load(std::memory_order_relaxed);
	if (At - Taken.load(std::memory_order_acquire) >= Waiting) return; // the sound card stands still
	Orders[At % Waiting] = New;
	Written.store(At + 1, std::memory_order_release);
}

void Desk::Play(Noise Which, double Gain, double Delay, double Speed) {
	if (!std::isfinite(Gain) || !std::isfinite(Delay) || !std::isfinite(Speed) || Speed <= 0) return;
	Send({Order::Start, Which, static_cast<float>(Gain), static_cast<float>(Delay), static_cast<float>(Speed)});
}

void Desk::Hush(double Seconds) {
	Send({Order::Quieten, Noise::Count, 0, static_cast<float>(Seconds), 0});
}

void Desk::Clear() {
	Send({Order::Drop, Noise::Count, 0, 0, 0});
}

void Desk::Obey() {
	std::uint32_t At = Taken.load(std::memory_order_relaxed);
	const std::uint32_t End = Written.load(std::memory_order_acquire);
	for (; At != End; ++At) {
		const Order& Next = Orders[At % Waiting];
		if (Next.What == Order::Quieten) {
			HushLeft = Next.Delay;
		} else if (Next.What == Order::Drop) {
			for (Voice& Each : Voices) Each.bLeaving = true;
		} else {
			const Take& Sound = Noises->Get(Next.Which);
			if (Sound.Left.empty()) continue;
			for (Voice& Each : Voices) {
				if (Each.Sound) continue;
				Each = Voice{};
				Each.Sound = &Sound;
				Each.Speed = Next.Speed * Rate / OutRate;
				Each.Gain = Next.Gain;
				Each.Delay = static_cast<std::int64_t>(Next.Delay * OutRate);
				break;
			}
		}
	}
	Taken.store(At, std::memory_order_release);
}

double Desk::Glide(Dial Which, double Seconds) {
	const auto Slot = static_cast<std::size_t>(Which);
	const double Goal = Wanted[Slot].load(std::memory_order_relaxed), Slow = std::max(0.001f, Pace[Slot].load(std::memory_order_relaxed));
	Now[Slot] += (Goal - Now[Slot]) * (1 - std::exp(-Seconds / Slow));
	return Now[Slot];
}

void Desk::Render(float* Out, int Frames) {
	const auto Quiet = [&] { std::fill(Out, Out + static_cast<std::ptrdiff_t>(Frames) * 2, 0.0f); };
	if (!Noises->IsReady()) return Quiet();
	// Before obeying: what is sent during a pause belongs to the moment play goes on.
	if (Wanted[0].load(std::memory_order_relaxed) <= 0 && Now[0] < Silence) return Quiet();
	Obey();

	const Take& Wind = Noises->Get(Noise::Wind);
	const auto Length = static_cast<double>(Wind.Left.size());
	const double WindStep = Rate / OutRate;

	for (int Start = 0; Start < Frames; Start += Block) {
		const int Many = std::min(Block, Frames - Start);
		const double Seconds = Many / OutRate;

		// The dials move in small steps, and loudness slides within each step.
		const double WindFrom = Now[static_cast<std::size_t>(Dial::Wind)] * Hushed, RushFrom = Now[static_cast<std::size_t>(Dial::Rush)] * Hushed;
		const double WaterFrom = Now[static_cast<std::size_t>(Dial::Water)], MasterFrom = Now[static_cast<std::size_t>(Dial::Master)];
		if (HushLeft > 0) {
			HushLeft -= Seconds;
			Hushed *= std::exp(-Seconds / 0.018);
		} else {
			Hushed += (1 - Hushed) * (1 - std::exp(-Seconds / 0.4));
		}
		// Slow, uneven gusts.
		Gust[0] = std::fmod(Gust[0] + Seconds * 0.13, 1.0);
		Gust[1] = std::fmod(Gust[1] + Seconds * 0.37, 1.0);
		const double Gusts = 1 + 0.10 * std::sin(Tau * Gust[0]) + 0.06 * std::sin(Tau * Gust[1]);
		const double WindTo = Glide(Dial::Wind, Seconds) * Hushed, RushTo = Glide(Dial::Rush, Seconds) * Hushed;
		const double WaterTo = Glide(Dial::Water, Seconds), MasterTo = Glide(Dial::Master, Seconds);
		WindFilter.LowPass(Glide(Dial::Tone, Seconds), 1, OutRate);
		RushFilter.BandPass(Glide(Dial::Hiss, Seconds), 0.8, OutRate);
		const double Cut = Glide(Dial::Muffle, Seconds);
		Ears.LowPass(std::min(Cut, OpenAir), 0.6, OutRate);

		double Mix[Block][2] = {};
		for (int Index = 0; Index < Many; ++Index) {
			const double Share = (Index + 1.0) / Many;
			const double WindGain = (WindFrom + (WindTo - WindFrom) * Share) * Gusts;
			const double RushGain = RushFrom + (RushTo - RushFrom) * Share, WaterGain = WaterFrom + (WaterTo - WaterFrom) * Share;
			for (int Side = 0; Side < 2; ++Side) {
				const double Raw = Between(Side ? Wind.Right : Wind.Left, WindAt, true);
				Mix[Index][Side] = WindFilter(Side, Raw) * WindGain + RushFilter(Side, Raw) * RushGain + WaterFilter(Side, Raw) * WaterGain;
			}
			WindAt += WindStep;
			if (WindAt >= Length) WindAt -= Length;
		}

		int Alive = 0;
		for (Voice& Each : Voices) {
			if (!Each.Sound) continue;
			const auto End = static_cast<double>(Each.Sound->Left.size());
			for (int Index = 0; Index < Many; ++Index) {
				if (Each.Delay > 0) {
					--Each.Delay;
					continue;
				}
				if (Each.bLeaving) Each.Fade *= 0.9985;
				const double Gain = Each.Gain * Each.Fade;
				const double Left = Between(Each.Sound->Left, Each.At, false) * Gain;
				Mix[Index][0] += Left;
				Mix[Index][1] += Each.Sound->IsWide() ? Between(Each.Sound->Right, Each.At, false) * Gain : Left;
				Each.At += Each.Speed;
				if (Each.At >= End) break;
			}
			if (Each.At >= End || Each.Fade < Silence || (Each.bLeaving && Each.Delay > 0)) Each.Sound = nullptr;
			else ++Alive;
		}
		Playing.store(Alive, std::memory_order_relaxed);

		for (int Index = 0; Index < Many; ++Index) {
			double Left = Ears(0, Mix[Index][0]), Right = Ears(1, Mix[Index][1]);
			if (Cut >= OpenAir) {
				Left = Mix[Index][0];
				Right = Mix[Index][1];
			}
			Limit(Left, Right);
			const double Master = MasterFrom + (MasterTo - MasterFrom) * (Index + 1.0) / Many;
			Out[(Start + Index) * 2] = static_cast<float>(Left * Master);
			Out[(Start + Index) * 2 + 1] = static_cast<float>(Right * Master);
		}
	}
}

} // namespace zsound
