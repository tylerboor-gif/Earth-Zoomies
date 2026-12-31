#include "Debris.h"
#include <algorithm>
#include <cmath>

namespace zbreak
{
namespace
{
constexpr float Row = 1.87f / 19; // one plank of the scan is this wide, metres

Tint shade(Tint t, float by) { return {{t[0] * by, t[1] * by, t[2] * by}}; }

Vertex corner(V3 p, V3 n, float u, float v, Stuff stuff, const Tint& tint)
{
	Vertex x;
	x.p = p;
	x.n = n;
	x.u = u;
	x.v = v;
	x.c = {{std::min(1.0f, tint[0]), std::min(1.0f, tint[1]), std::min(1.0f, tint[2]), alphaOf(stuff)}};
	return x;
}

float lattice(int x, int y, uint32_t seed)
{
	uint32_t h = uint32_t(x) * 374761393u + uint32_t(y) * 668265263u + seed * 2246822519u;
	h = (h ^ (h >> 13)) * 1274126177u;
	return float((h ^ (h >> 16)) & 0xffffu) / 65535.0f;
}
} // namespace

float noise(float x, float y, uint32_t seed)
{
	const float fx = std::floor(x), fy = std::floor(y);
	const int ix = int(fx), iy = int(fy);
	float u = x - fx, v = y - fy;
	u = u * u * (3 - 2 * u);
	v = v * v * (3 - 2 * v);
	const float a = lattice(ix, iy, seed), b = lattice(ix + 1, iy, seed), c = lattice(ix, iy + 1, seed), d = lattice(ix + 1, iy + 1, seed);
	return (a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v;
}

float rough(float x, float y, uint32_t seed)
{
	return noise(x, y, seed) * 0.55f + noise(x * 2.1f + 7, y * 2.1f, seed + 1) * 0.28f + noise(x * 4.3f, y * 4.3f + 3, seed + 2) * 0.17f;
}

Frame lying(V3 at, V3 way, V3 up, float roll)
{
	Frame f;
	f.at = at;
	f.x = unit(way, {1, 0, 0});
	const V3 side = unit(cross(up, f.x), cross(f.x, std::fabs(f.x.z) < 0.9f ? V3{0, 0, 1} : V3{1, 0, 0}));
	const V3 top = cross(f.x, side);
	f.y = side * std::cos(roll) + top * std::sin(roll);
	f.z = cross(f.x, f.y);
	return f;
}

void Debris::face(V3 a, V3 b, V3 c, V3 d, V3 out, Stuff stuff, Tint tint, std::array<float, 8> uv)
{
	const V3 n = unit(cross(b - a, c - a) + cross(c - a, d - a), out);
	Vertex v[4] = {corner(a, n, uv[0], uv[1], stuff, tint), corner(b, n, uv[2], uv[3], stuff, tint), corner(c, n, uv[4], uv[5], stuff, tint), corner(d, n, uv[6], uv[7], stuff, tint)};
	if (dot(n, out) < 0)
	{
		for (Vertex& x : v) x.n = n * -1;
		std::swap(v[1], v[3]);
	}
	to.push_back({v[0], v[1], v[2], section});
	to.push_back({v[0], v[2], v[3], section});
}

void Debris::box(const Frame& f, V3 h, Stuff stuff, Tint tint)
{
	const float s = dice.in(0, 5), t = stuff == Stuff::Wood ? std::floor(dice.in(0, 19)) * Row : dice.in(0, 5);
	const auto side = [&](V3 mid, V3 a, V3 b, float la, float lb, V3 out) {
		face(mid - a - b, mid + a - b, mid + a + b, mid - a + b, out, stuff, tint, {{s, t, s + 2 * la, t, s + 2 * la, t + 2 * lb, s, t + 2 * lb}});
	};
	const V3 x = f.x * h.x, y = f.y * h.y, z = f.z * h.z;
	side(f.at + z, x, y, h.x, h.y, f.z);
	side(f.at - z, x, y, h.x, h.y, f.z * -1);
	side(f.at + y, x, z, h.x, h.z, f.y);
	side(f.at - y, x, z, h.x, h.z, f.y * -1);
	side(f.at + x, y, z, h.y, h.z, f.x);
	side(f.at - x, y, z, h.y, h.z, f.x * -1);
}

void Debris::board(const Frame& f, V3 h, float teeth, Tint tint)
{
	constexpr int Ribs = 4;
	const float s = dice.in(0, 5), t = std::floor(dice.in(0, 19)) * Row + Row * 0.12f, wide = std::min(Row * 0.76f, 2 * h.y);
	float left[Ribs + 1], right[Ribs + 1], y[Ribs + 1];
	const bool sawn = dice.in(0, 1) < 0.35f; // one end as the carpenter left it
	for (int i = 0; i <= Ribs; i++)
	{
		y[i] = h.y * (2 * float(i) / Ribs - 1);
		if (i > 0 && i < Ribs) y[i] += h.y * dice.in(-0.18f, 0.18f);
		left[i] = -h.x + (sawn ? 0 : teeth * dice.in(0, 1));
		right[i] = h.x - teeth * dice.in(0, 1);
	}
	const auto v = [&](int i) { return t + wide * (y[i] / h.y * 0.5f + 0.5f); };
	const Tint raw{{std::min(1.0f, tint[0] * 1.5f), std::min(1.0f, tint[1] * 1.42f), std::min(1.0f, tint[2] * 1.3f)}}; // fresh wood in the break
	for (int i = 0; i < Ribs; i++)
	{
		for (const float up : {1.0f, -1.0f})
			face(f.out(left[i], y[i], h.z * up), f.out(right[i], y[i], h.z * up), f.out(right[i + 1], y[i + 1], h.z * up), f.out(left[i + 1], y[i + 1], h.z * up), f.z * up, Stuff::Wood, tint,
				{{s + left[i], v(i), s + right[i], v(i), s + right[i + 1], v(i + 1), s + left[i + 1], v(i + 1)}});
		face(f.out(right[i], y[i], -h.z), f.out(right[i + 1], y[i + 1], -h.z), f.out(right[i + 1], y[i + 1], h.z), f.out(right[i], y[i], h.z), f.x, Stuff::Wood, raw, {{s, v(i), s, v(i + 1), s + 0.02f, v(i + 1), s + 0.02f, v(i)}});
		face(f.out(left[i], y[i], -h.z), f.out(left[i + 1], y[i + 1], -h.z), f.out(left[i + 1], y[i + 1], h.z), f.out(left[i], y[i], h.z), f.x * -1, Stuff::Wood, sawn ? tint : raw, {{s, v(i), s, v(i + 1), s + 0.02f, v(i + 1), s + 0.02f, v(i)}});
	}
	for (const int i : {0, Ribs})
		face(f.out(left[i], y[i], -h.z), f.out(right[i], y[i], -h.z), f.out(right[i], y[i], h.z), f.out(left[i], y[i], h.z), f.y * (i ? 1.0f : -1.0f), Stuff::Wood, tint,
			{{s + left[i], t, s + right[i], t, s + right[i], t + 2 * h.z, s + left[i], t + 2 * h.z}});
}

void Debris::sheet(const Frame& f, float radius, float thickness, Stuff stuff, Tint front, Tint back)
{
	const int n = 5 + int(dice.next() % 4);
	const float s = dice.in(0, 5), t = dice.in(0, 5), turn = dice.in(0, 6.283f), stretch = dice.in(0.55f, 1), bend = radius * dice.in(-0.12f, 0.12f);
	std::vector<std::array<float, 3>> rim;
	for (int i = 0; i < n; i++)
	{
		const float a = turn + (float(i) + dice.in(-0.35f, 0.35f)) * 6.2832f / float(n), r = radius * dice.in(0.55f, 1);
		const float x = std::cos(a) * r, y = std::sin(a) * r * stretch;
		rim.push_back({{x, y, bend * (x * x) / (radius * radius)}});
	}
	const float h = thickness / 2;
	for (int i = 0; i < n; i++)
	{
		const auto &p = rim[size_t(i)], &q = rim[size_t((i + 1) % n)];
		for (const float up : {1.0f, -1.0f})
		{
			const Tint& tint = up > 0 ? front : back;
			const V3 a = f.out(0, 0, h * up), b = f.out(p[0], p[1], p[2] + h * up), c = f.out(q[0], q[1], q[2] + h * up);
			V3 k = unit(cross(b - a, c - a), f.z);
			Vertex va = corner(a, f.z * up, s, t, stuff, tint), vb = corner(b, f.z * up, s + p[0], t + p[1], stuff, tint), vc = corner(c, f.z * up, s + q[0], t + q[1], stuff, tint);
			if (dot(k, f.z) * up < 0) std::swap(vb, vc);
			to.push_back({va, vb, vc, section});
		}
		face(f.out(p[0], p[1], p[2] - h), f.out(q[0], q[1], q[2] - h), f.out(q[0], q[1], q[2] + h), f.out(p[0], p[1], p[2] + h), f.x * (p[0] + q[0]) + f.y * (p[1] + q[1]), stuff, shade(front, 1.15f),
			{{s + p[0], t, s + q[0], t, s + q[0], t + thickness, s + p[0], t + thickness}});
	}
}

void Debris::lump(const Frame& f, V3 h, Stuff stuff, Tint tint)
{
	V3 k[8];
	for (int i = 0; i < 8; i++)
		k[i] = f.out((i & 1 ? h.x : -h.x) * dice.in(0.55f, 1), (i & 2 ? h.y : -h.y) * dice.in(0.55f, 1), (i & 4 ? h.z : -h.z) * dice.in(0.55f, 1));
	const float s = dice.in(0, 5), t = dice.in(0, 5);
	const auto side = [&](int a, int b, int c, int d, V3 out, float u, float v) {
		face(k[a], k[b], k[c], k[d], out, stuff, tint, {{s, t, s + 2 * u, t, s + 2 * u, t + 2 * v, s, t + 2 * v}});
	};
	side(4, 5, 7, 6, f.z, h.x, h.y);
	side(0, 1, 3, 2, f.z * -1, h.x, h.y);
	side(0, 1, 5, 4, f.y * -1, h.x, h.z);
	side(2, 3, 7, 6, f.y, h.x, h.z);
	side(0, 2, 6, 4, f.x * -1, h.y, h.z);
	side(1, 3, 7, 5, f.x, h.y, h.z);
}

void Debris::lumber(const Frame& f, float length)
{
	// What an American house is made of: two by fours, joists, laths and sheathing boards.
	const float kind = dice.in(0, 1), old = dice.in(0.55f, 1.0f), grey = dice.in(0, 1);
	const Tint tint{{old, old * (0.92f + 0.06f * grey), old * (0.8f + 0.18f * grey)}};
	const V3 half = kind < 0.5f ? V3{length / 2, 0.0445f, 0.019f} : kind < 0.68f ? V3{length / 2, 0.1f, 0.019f} : kind < 0.85f ? V3{length / 2, 0.07f, 0.01f} : V3{length / 2 * 0.7f, 0.02f, 0.008f};
	board(f, half, std::min(0.3f, length * 0.25f) * dice.in(0.3f, 1), tint);
}

void Debris::chip(const Frame& f, float size, Stuff stuff, Tint tint)
{
	const float a = size * dice.in(0.5f, 1), b = size * dice.in(0.25f, 0.8f), c = size * dice.in(0.5f, 1), d = size * dice.in(0.25f, 0.8f), s = dice.in(0, 5), t = dice.in(0, 5);
	const float up = size * 0.35f;
	face(f.out(-a, dice.in(-b, b), 0), f.out(dice.in(-a, a) * 0.6f, -b, up * dice.in(0, 1)), f.out(c, dice.in(-d, d), up * dice.in(0, 1)), f.out(dice.in(-c, c) * 0.6f, d, 0), f.z, stuff, tint,
		{{s - a, t, s, t - b, s + c, t, s, t + d}});
}

void Debris::brick(const Frame& f, Tint tint)
{
	const float whole = dice.in(0, 1) < 0.4f ? 1 : dice.in(0.35f, 0.8f), by = dice.in(0.7f, 1.2f);
	const V3 half{0.097f * whole, 0.045f, 0.03f};
	if (whole == 1) box(f, half, Stuff::Stone, shade(tint, by));
	else lump(f, half * 1.15f, Stuff::Stone, shade(tint, by));
}
} // namespace zbreak
