// Packs a picture as Bc1.h does and reads it back as a graphics chip would. usage: bc1 <wide> <raw bgra file>
#include "Core/Bc1.h"
#include <chrono>
#include <cstdio>
#include <fstream>
#include <iterator>
#include <vector>

int main(int Count, char** Words)
{
	const int Wide = std::atoi(Words[1]), Rows = (Wide + 3) / 4;
	std::ifstream File(Words[2], std::ios::binary);
	const std::vector<uint8_t> From((std::istreambuf_iterator<char>(File)), {});
	if (From.size() != size_t(Wide) * Wide * 4) return 2;
	std::vector<uint8_t> Packed(size_t(Rows) * Rows * 8);
	const auto Began = std::chrono::steady_clock::now();
	for (int Row = 0; Row < Rows; Row++) ZoomiesPlace::PackRow(From.data(), Wide, Row, Packed.data() + size_t(Row) * Rows * 8);
	const double Took = std::chrono::duration<double>(std::chrono::steady_clock::now() - Began).count();
	double Sum = 0;
	for (int Y = 0; Y < Wide; Y++) for (int X = 0; X < Wide; X++)
	{
		const uint8_t* const B = Packed.data() + (size_t(Y / 4) * Rows + X / 4) * 8;
		const int Ends[] = { B[0] | B[1] << 8, B[2] | B[3] << 8 }, Spot = (B[4] | B[5] << 8 | B[6] << 16 | uint32_t(B[7]) << 24) >> ((Y % 4 * 4 + X % 4) * 2) & 3;
		// Were the first not the larger, the fourth spot would be see-through.
		if (Ends[0] < Ends[1] || (Ends[0] == Ends[1] && Spot)) return std::puts("FAILED: order"), 1;
		for (int C = 0; C < 3; C++)
		{
			const int Shift = C == 0 ? 0 : C == 1 ? 5 : 11, Most = C == 1 ? 63 : 31;
			const double P = (Ends[0] >> Shift & Most) * 255.0 / Most, Q = (Ends[1] >> Shift & Most) * 255.0 / Most, Is = Spot == 0 ? P : Spot == 1 ? Q : Spot == 2 ? (2 * P + Q) / 3 : (P + 2 * Q) / 3;
			const double Off = Is - From[(size_t(Y) * Wide + X) * 4 + C];
			Sum += Off * Off;
		}
	}
	const double Peak = 10 * std::log10(255.0 * 255.0 / (Sum / (double(Wide) * Wide * 3)));
	std::printf("%s: %.1f dB, %.0f ms for %d by %d\n", Peak > 30 ? "all right" : "FAILED", Peak, Took * 1000, Wide, Wide);
	return Peak > 30 ? 0 : 1;
}
