#pragma once
// Every sound of the flight, worked out once from noise and sine waves. Plain C++, no Unreal.
// The same sounds as the browser game's src/flyer/flight-sound.js and boom-sound.js.
#include <array>
#include <atomic>
#include <cstdint>
#include <string>
#include <vector>

namespace zsound {

/** All samples are made at this rate. The desk converts them to the sound card's own. */
inline constexpr double Rate = 44100;

enum class Noise { Wind, Thud, Oof, Whoosh, Splash, Boom, Rumble, Surge, ChuteOpen, ChuteCut, Scream1, Scream2, Scream3, Count };
inline constexpr int NoiseCount = static_cast<int>(Noise::Count);

/** One channel, or two that differ in their noise, which sounds wide. */
struct Take {
	std::vector<float> Left, Right;
	bool IsWide() const { return !Right.empty(); }
};

/** Filled once on a worker thread, read by the sound thread afterwards. */
class Library {
public:
	/** Takes a good tenth of a second or more: never on the game's own thread. */
	void Bake();
	/** A recording: the bytes of a WAV file with 16 bits and one channel at 44.1 kHz. Before Bake. */
	bool Read(Noise Which, const std::uint8_t* Bytes, std::size_t Size);

	bool IsReady() const { return bReady.load(std::memory_order_acquire); }
	const Take& Get(Noise Which) const { return Takes[static_cast<int>(Which)]; }

private:
	std::array<Take, NoiseCount> Takes;
	std::atomic<bool> bReady{false};
};

} // namespace zsound
