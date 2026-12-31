// The broken things a building leaves: splintered lumber, bricks, sheets of plaster and plywood, shingles.
// Plain C++, no Unreal. What each is made of travels in the alpha of its vertex colour, its tint in the rest.
#pragma once
#include "Break.h"

namespace zbreak
{
enum class Stuff : uint8_t { Fines, Wood, Plaster, Stone, Plain }; // the material (setup script, WRECK) counts the same way
inline float alphaOf(Stuff s) { return float(s) * 0.25f; }

using Tint = std::array<float, 3>;

struct Frame
{
	V3 at, x{1, 0, 0}, y{0, 1, 0}, z{0, 0, 1};
	V3 out(float a, float b, float c) const { return at + x * a + y * b + z * c; }
};
// Lies along `way`, its flat side towards `up`, rolled by `roll`.
Frame lying(V3 at, V3 way, V3 up, float roll);

struct Debris
{
	Soup& to;
	uint16_t section;
	Dice& dice;

	void box(const Frame& f, V3 half, Stuff stuff, Tint tint);
	// Ends torn off in teeth. Teeth: how long, metres.
	void board(const Frame& f, V3 half, float teeth, Tint tint);
	// An irregular piece of a sheet, one side in another colour.
	void sheet(const Frame& f, float radius, float thickness, Stuff stuff, Tint front, Tint back);
	// A lump with crooked corners.
	void lump(const Frame& f, V3 half, Stuff stuff, Tint tint);

	void lumber(const Frame& f, float length);
	void brick(const Frame& f, Tint tint);
	// A flake that lies there: two triangles, so there can be thousands.
	void chip(const Frame& f, float size, Stuff stuff, Tint tint);

private:
	void face(V3 a, V3 b, V3 c, V3 d, V3 out, Stuff stuff, Tint tint, std::array<float, 8> uv);
};

// Smooth noise between 0 and 1, and several octaves of it.
float noise(float x, float y, uint32_t seed);
float rough(float x, float y, uint32_t seed);
} // namespace zbreak
