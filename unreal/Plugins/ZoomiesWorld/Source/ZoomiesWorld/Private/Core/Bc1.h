#pragma once

#include <algorithm>
#include <cmath>
#include <cstdint>

/** Pictures at an eighth of their size, as graphics chips read them (BC1, also called DXT1). Plain C++, so that it can be tested alone. */
namespace ZoomiesPlace
{
	/** Four by four pixels, each blue, green, red, alpha, to eight bytes. Two colours at the ends of a line, and for each pixel one of four spots on it. */
	inline void PackBlock(const uint8_t (&Pixels)[64], uint8_t* Out)
	{
		float Mean[3] = {}, Spread[6] = {};
		for (int I = 0; I < 16; I++) for (int C = 0; C < 3; C++) Mean[C] += Pixels[I * 4 + C] / 16.0f;
		for (int I = 0; I < 16; I++)
		{
			const float B = Pixels[I * 4] - Mean[0], G = Pixels[I * 4 + 1] - Mean[1], R = Pixels[I * 4 + 2] - Mean[2];
			Spread[0] += B * B, Spread[1] += B * G, Spread[2] += B * R, Spread[3] += G * G, Spread[4] += G * R, Spread[5] += R * R;
		}
		// The direction in which the colours differ most.
		float Way[3] = { 1.0f, 1.0f, 1.0f };
		for (int Turn = 0; Turn < 4; Turn++)
		{
			const float X = Spread[0] * Way[0] + Spread[1] * Way[1] + Spread[2] * Way[2], Y = Spread[1] * Way[0] + Spread[3] * Way[1] + Spread[4] * Way[2], Z = Spread[2] * Way[0] + Spread[4] * Way[1] + Spread[5] * Way[2];
			const float Most = std::max({ std::fabs(X), std::fabs(Y), std::fabs(Z) });
			if (Most < 1e-3f) break;
			Way[0] = X / Most, Way[1] = Y / Most, Way[2] = Z / Most;
		}
		const float Long = Way[0] * Way[0] + Way[1] * Way[1] + Way[2] * Way[2];
		float Low = 1e9f, High = -1e9f;
		for (int I = 0; I < 16; I++)
		{
			const float At = ((Pixels[I * 4] - Mean[0]) * Way[0] + (Pixels[I * 4 + 1] - Mean[1]) * Way[1] + (Pixels[I * 4 + 2] - Mean[2]) * Way[2]) / Long;
			Low = std::min(Low, At), High = std::max(High, At);
		}
		// A little inside the outermost pixels, where the four spots serve all of them better.
		const float Inset = (High - Low) / 16.0f;
		const auto Pack = [&](float At)
		{
			const auto One = [&](int C, int Most) { return static_cast<int>(std::clamp(Mean[C] + Way[C] * At, 0.0f, 255.0f) * Most / 255.0f + 0.5f); };
			return One(2, 31) << 11 | One(1, 63) << 5 | One(0, 31);
		};
		int A = Pack(High - Inset), B = Pack(Low + Inset);
		if (A < B) std::swap(A, B);
		uint32_t Spots = 0;
		if (A != B)
		{
			int Colours[4][3];
			const auto Open = [](int Packed, int* To) { const int R = Packed >> 11, G = Packed >> 5 & 63, L = Packed & 31; To[0] = L << 3 | L >> 2, To[1] = G << 2 | G >> 4, To[2] = R << 3 | R >> 2; };
			Open(A, Colours[0]);
			Open(B, Colours[1]);
			for (int C = 0; C < 3; C++) Colours[2][C] = (Colours[0][C] * 2 + Colours[1][C]) / 3, Colours[3][C] = (Colours[0][C] + Colours[1][C] * 2) / 3;
			for (int I = 0; I < 16; I++)
			{
				int Best = 0, Least = 1 << 30;
				for (int K = 0; K < 4; K++)
				{
					const int X = Pixels[I * 4] - Colours[K][0], Y = Pixels[I * 4 + 1] - Colours[K][1], Z = Pixels[I * 4 + 2] - Colours[K][2], Away = X * X + Y * Y * 2 + Z * Z;
					if (Away < Least) Least = Away, Best = K;
				}
				Spots |= static_cast<uint32_t>(Best) << I * 2;
			}
		}
		const uint8_t Bytes[] = { uint8_t(A), uint8_t(A >> 8), uint8_t(B), uint8_t(B >> 8), uint8_t(Spots), uint8_t(Spots >> 8), uint8_t(Spots >> 16), uint8_t(Spots >> 24) };
		std::copy(Bytes, Bytes + 8, Out);
	}

	/** One row of blocks of a square picture. Beyond its edge the last pixels go on. */
	inline void PackRow(const uint8_t* From, int Wide, int Row, uint8_t* Out)
	{
		for (int Column = 0; Column < (Wide + 3) / 4; Column++)
		{
			uint8_t Pixels[64];
			for (int J = 0; J < 4; J++) for (int I = 0; I < 4; I++)
			{
				const uint8_t* const P = From + (size_t(std::min(Row * 4 + J, Wide - 1)) * Wide + std::min(Column * 4 + I, Wide - 1)) * 4;
				std::copy(P, P + 4, Pixels + (J * 4 + I) * 4);
			}
			PackBlock(Pixels, Out + Column * 8);
		}
	}
}
