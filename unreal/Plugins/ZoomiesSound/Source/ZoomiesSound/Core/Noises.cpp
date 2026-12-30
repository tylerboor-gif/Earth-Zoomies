#include "Noises.h"

#include <algorithm>
#include <cmath>
#include <cstring>
#include <random>

namespace zsound {
namespace {

constexpr double Tau = 6.283185307179586;

double Ease(double Start, double End, double Value) {
	const double T = std::clamp((Value - Start) / (End - Start), 0.0, 1.0);
	return T * T * (3 - 2 * T);
}

/** Up quickly, down slowly, silent before zero. */
double Strike(double Time, double Rise, double Decay) {
	if (Time <= 0) return 0;
	return (1 - std::exp(-Time * Rise)) * std::exp(-Time * Decay);
}

/** Even noise from -1 to 1, the same in every game. */
class Hiss {
public:
	explicit Hiss(unsigned Seed) : Dice(Seed) {}
	double operator()() { return Unit() * 2 - 1; }
	double Unit() { return static_cast<double>(Dice()) / 4294967296.0; }

private:
	std::mt19937 Dice;
};

template <typename Shape>
std::vector<float> Render(double Seconds, Shape&& At) {
	std::vector<float> Samples(static_cast<std::size_t>(Rate * Seconds));
	for (std::size_t Index = 0; Index < Samples.size(); ++Index) Samples[Index] = static_cast<float>(At(static_cast<double>(Index) / Rate));
	return Samples;
}

/** Noise that repeats without a seam: what follows the last sample is blended into the first ones. */
std::vector<float> Wind(unsigned Seed) {
	Hiss Next(Seed);
	const auto Length = static_cast<std::size_t>(Rate * 9), Overlap = static_cast<std::size_t>(Rate);
	std::vector<float> Noise(Length + Overlap);
	double Brown = 0;
	for (float& Sample : Noise) {
		Brown = Brown * 0.962 + Next() * 0.052;
		Sample = static_cast<float>(Brown * 1.85 + Next() * 0.13);
	}
	std::vector<float> Loop(Noise.begin(), Noise.begin() + static_cast<std::ptrdiff_t>(Length));
	for (std::size_t Index = 0; Index < Overlap; ++Index) {
		const double Turn = static_cast<double>(Index) / static_cast<double>(Overlap) * Tau / 4;
		Loop[Index] = static_cast<float>(Noise[Index] * std::sin(Turn) + Noise[Length + Index] * std::cos(Turn));
	}
	return Loop;
}

std::vector<float> Thud(unsigned Seed) {
	Hiss Next(Seed);
	double Rumble = 0, Before = 0;
	return Render(0.43, [&](double T) {
		const double N = Next();
		Rumble = Rumble * 0.89 + N * 0.11;
		const double Grit = N - Before;
		Before = N;
		const double Weight = std::sin(T * Tau * (45 + 35 * std::exp(-T * 25))) * Strike(T, 550, 19) * 0.78;
		const double Smack = (Rumble * 0.85 + Grit * 0.11) * Strike(T, 1550, 44);
		const double Scrape = (Rumble * 0.7 + N * 0.08) * Strike(T - 0.045, 92, 26);
		return std::tanh((Weight + Smack + Scrape) * 1.7) * (1 - Ease(0.35, 0.43, T));
	});
}

/** A pitch drop and moving vowel resonances make a short voiced exhale. */
std::vector<float> Oof(unsigned Seed) {
	Hiss Next(Seed);
	double Phase = 0, Before = 0;
	const auto Resonance = [](double Frequency, double Center, double Width) { return 1 / (1 + std::pow((Frequency - Center) / Width, 2)); };
	return Render(0.34, [&](double T) {
		const double Frequency = 97 + 45 * std::exp(-T * 9) + 11 * std::sin(T * 41) * std::exp(-T * 18);
		Phase += Frequency * Tau / Rate;
		const double End = Ease(0.12, 0.24, T);
		double Voice = 0;
		for (int Number = 1; Number <= 19; ++Number) {
			const double Harmonic = Number * Frequency;
			const double Mouth = Resonance(Harmonic, 367 + End * 102, 95) + 0.58 * Resonance(Harmonic, 860 + End * 175, 134)
				+ 0.20 * Resonance(Harmonic, 2240, 230);
			Voice += std::sin(Phase * Number + Number * 0.24) * Mouth / std::pow(Number, 0.84);
		}
		const double N = Next();
		const double Breath = (N - Before * 0.72) * Strike(T - 0.137, 90, 19);
		Before = N;
		return std::tanh(Voice * Strike(T, 93, 6.4) * (1 - End) * 2.6 + Breath * 0.32) * (1 - Ease(0.28, 0.34, T));
	});
}

/** Air closing behind him as he leaves: noise that climbs, then falls away. */
std::vector<float> Whoosh(unsigned Seed) {
	Hiss Next(Seed);
	double Low = 0, Lower = 0;
	return Render(0.95, [&](double T) {
		const double Climb = 0.02 + 0.16 * std::exp(-std::pow((T - 0.24) / 0.17, 2));
		Low += (Next() - Low) * Climb;
		Lower += (Low - Lower) * Climb * 0.25;
		const double Swell = Ease(0, 0.2, T) * std::exp(-std::max(0.0, T - 0.2) * 5.2);
		return std::tanh((Low - Lower) * 3.4 * Swell) * (1 - Ease(0.75, 0.95, T));
	});
}

/** A slap, then the hiss of falling water over a low gulp. */
std::vector<float> Splash(unsigned Seed) {
	Hiss Next(Seed);
	double Low = 0, Body = 0;
	return Render(1.9, [&](double T) {
		const double N = Next();
		Low += (N - Low) * (0.10 + 0.55 * std::exp(-T * 5));
		Body += (N - Body) * 0.045;
		const double Slap = N * std::exp(-T * 46) * 0.8;
		const double Rush = Low * Ease(0, 0.05, T) * std::exp(-T * 2.7) * 1.25;
		const double Patter = Next.Unit() < 0.035 ? N * Ease(0.22, 0.5, T) * std::exp(-T * 2.1) * 0.55 : 0;
		const double Gulp = std::sin(Tau * (74 * T + 34 * std::exp(-T * 9))) * std::exp(-T * 8) * 0.75;
		return std::tanh((Slap + Rush + Patter + Gulp + Body * 2.4 * std::exp(-T * 5)) * 1.3) * (1 - std::exp(-T * 1500)) * (1 - Ease(1.5, 1.9, T));
	});
}

/** A sonic boom from close by: two hard pressure cracks from his bow and tail shocks, a thump in the
    chest, then thunder rolling away across the land. */
std::vector<float> Boom(unsigned Seed) {
	constexpr double Seconds = 3.4;
	constexpr double Cracks[2][2] = {{0.004, 1}, {0.122, 0.82}};
	constexpr double Echoes[4][3] = {{0.36, 0.30, 0.05}, {0.71, 0.22, 0.09}, {1.18, 0.15, 0.14}, {1.80, 0.09, 0.2}};
	Hiss Next(Seed);
	double Low = 0, Mid = 0, Deep = 0;
	return Render(Seconds, [&](double T) {
		const double N = Next();
		Low += (N - Low) * 0.020;
		Mid += (N - Mid) * 0.16;
		Deep += (Low - Deep) * 0.012;
		double Value = 0;
		for (const auto& [At, Level] : Cracks) {
			const double U = T - At;
			if (U < 0) continue;
			// Up in an instant, then the pressure sags below the air around it.
			Value += Level * (std::exp(-U * 210) - 0.42 * std::exp(-U * 34) * (1 - std::exp(-U * 160))) * 1.15;
			Value += Level * Mid * 1.5 * std::exp(-U * 48);
			Value += Level * std::sin(Tau * (34 * U + 5.2 * (1 - std::exp(-U * 17)))) * std::exp(-U * 8.5) * 0.85;
		}
		for (const auto& [At, Level, Spread] : Echoes) {
			const double U = T - At;
			if (U > 0) Value += Level * Low * 11 * (1 - std::exp(-U / Spread * 3)) * std::exp(-U * 3.1);
		}
		const double Roll = (1 - std::exp(-std::max(0.0, T - 0.1) * 9)) * std::exp(-T * 1.25);
		Value += (Low * 3.2 + Deep * 16) * Roll * (0.75 + 0.25 * std::sin(T * 9.1) * std::sin(T * 5.3 + 1));
		return std::tanh(Value * 1.25) * std::min(1.0, (Seconds - T) * 3);
	});
}

/** The same boom once it has been to the ground or a mile away: no crack left, only two soft blows and thunder. */
std::vector<float> Rumble(unsigned Seed) {
	constexpr double Seconds = 2.8;
	Hiss Next(Seed);
	double Low = 0, Deep = 0;
	return Render(Seconds, [&](double T) {
		Low += (Next() - Low) * 0.016;
		Deep += (Low - Deep) * 0.02;
		double Value = 0;
		for (const double At : {0.02, 0.15}) {
			const double U = T - At;
			if (U > 0) Value += std::sin(Tau * (31 * U + 1.6 * (1 - std::exp(-U * 12)))) * Strike(U, 60, 7) * 0.9;
		}
		const double Roll = Ease(0, 0.25, T) * std::exp(-T * 1.5) * (0.7 + 0.3 * std::sin(T * 7.3) * std::sin(T * 3.9 + 2));
		return std::tanh(Value + (Low * 4 + Deep * 9) * Roll) * std::min(1.0, (Seconds - T) * 3);
	});
}

/** Mach 3.2: no crack, just a deep swell of air giving way. */
std::vector<float> Surge(unsigned Seed) {
	constexpr double Seconds = 2.2;
	Hiss Next(Seed);
	double Low = 0, Mid = 0, Phase = 0;
	return Render(Seconds, [&](double T) {
		const double N = Next();
		Low += (N - Low) * 0.03;
		Mid += (N - Mid) * (0.05 + 0.22 * std::exp(-std::pow(T - 0.32, 2) * 14));
		Phase += (30 + 34 * std::exp(-T * 2.4)) / Rate;
		const double Swell = (1 - std::exp(-T * 9)) * std::exp(-T * 2.1);
		return std::tanh((std::sin(Phase * Tau) * 0.9 + Low * 5 + Mid * 1.1) * Swell * 1.5) * std::min(1.0, (Seconds - T) * 4);
	});
}

/** Cloth rattling out of the pack, faster and faster, until the canopy fills with a thump. */
std::vector<float> ChuteOpen(unsigned Seed) {
	Hiss Next(Seed);
	double Low = 0, Body = 0, Beat = 0, Slap = 0;
	return Render(1.7, [&](double T) {
		const double N = Next();
		Low += (N - Low) * 0.30;
		Body += (N - Body) * 0.03;
		Beat += (16 + 26 * Ease(0, 0.55, T)) / Rate;
		if (Beat >= 1) {
			Beat -= 1;
			Slap = 0.5 + Next.Unit() * 0.5;
		}
		Slap *= std::exp(-85 / Rate);
		const double Rattle = (Low * 1.3 + N * 0.15) * Slap * Ease(0, 0.08, T) * (1 - Ease(0.5, 0.75, T));
		const double Thump = std::sin(Tau * (52 * T + 3.2 * (1 - std::exp(-(T - 0.56) * 14)))) * Strike(T - 0.56, 260, 9) * 0.95;
		const double Gust = Body * 5.5 * Strike(T - 0.54, 60, 4.2) + Low * 0.55 * Strike(T - 0.55, 300, 13);
		const double Settle = Low * 0.22 * Ease(0.65, 0.8, T) * (1 - Ease(1.0, 1.7, T)) * (0.6 + 0.4 * std::sin(T * Tau * 9));
		return std::tanh((Rattle + Thump + Gust + Settle) * 1.25) * (1 - Ease(1.55, 1.7, T));
	});
}

/** Two buckles let go, and the cloth snaps away. */
std::vector<float> ChuteCut(unsigned Seed) {
	Hiss Next(Seed);
	double Low = 0;
	return Render(0.7, [&](double T) {
		const double N = Next();
		Low += (N - Low) * 0.35;
		const auto Click = [&](double At) { return (N * 0.5 + std::sin(Tau * 2350 * T) * 0.5) * Strike(T - At, 3000, 170); };
		const double Whip = Low * Strike(T - 0.06, 70, 9) * (0.6 + 0.4 * std::sin(Tau * 27 * T));
		return std::tanh((Click(0) * 0.8 + Click(0.045) * 0.6 + Whip * 1.1) * 1.3) * (1 - Ease(0.55, 0.7, T));
	});
}

} // namespace

void Library::Bake() {
	if (IsReady()) return;
	const auto Wide = [this](Noise Which, auto Make) {
		const auto Seed = static_cast<unsigned>(Which) * 2 + 11;
		Takes[static_cast<int>(Which)] = {Make(Seed), Make(Seed + 1)};
	};
	const auto Narrow = [this](Noise Which, auto Make) { Takes[static_cast<int>(Which)] = {Make(static_cast<unsigned>(Which) + 101), {}}; };
	Wide(Noise::Wind, Wind);
	Narrow(Noise::Thud, Thud);
	Narrow(Noise::Oof, Oof);
	Wide(Noise::Whoosh, Whoosh);
	Wide(Noise::Splash, Splash);
	Wide(Noise::Boom, Boom);
	Wide(Noise::Rumble, Rumble);
	Wide(Noise::Surge, Surge);
	Wide(Noise::ChuteOpen, ChuteOpen);
	Narrow(Noise::ChuteCut, ChuteCut);
	bReady.store(true, std::memory_order_release);
}

bool Library::Read(Noise Which, const std::uint8_t* Bytes, std::size_t Size) {
	const auto Number = [&](std::size_t At, int Width) {
		std::uint32_t Value = 0;
		for (int Index = 0; Index < Width; ++Index) Value |= static_cast<std::uint32_t>(Bytes[At + static_cast<std::size_t>(Index)]) << (8 * Index);
		return Value;
	};
	if (Size < 44 || std::memcmp(Bytes, "RIFF", 4) != 0 || std::memcmp(Bytes + 8, "WAVE", 4) != 0) return false;
	bool bFits = false;
	for (std::size_t At = 12; At + 8 <= Size;) {
		const std::size_t Long = Number(At + 4, 4), Start = At + 8;
		if (std::memcmp(Bytes + At, "fmt ", 4) == 0 && Long >= 16 && Start + 16 <= Size) {
			bFits = Number(Start, 2) == 1 && Number(Start + 2, 2) == 1 && Number(Start + 4, 4) == static_cast<std::uint32_t>(Rate) && Number(Start + 14, 2) == 16;
		} else if (std::memcmp(Bytes + At, "data", 4) == 0) {
			if (!bFits) return false;
			std::vector<float>& Samples = Takes[static_cast<int>(Which)].Left;
			Samples.resize(std::min(Long, Size - Start) / 2);
			for (std::size_t Index = 0; Index < Samples.size(); ++Index) {
				Samples[Index] = static_cast<float>(static_cast<std::int16_t>(Number(Start + Index * 2, 2))) / 32768.0f;
			}
			return !Samples.empty();
		}
		At = Start + Long + (Long & 1);
	}
	return false;
}

} // namespace zsound
