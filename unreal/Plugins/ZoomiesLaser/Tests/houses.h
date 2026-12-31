// Simple stand-ins for what the city hands over.
#pragma once
#include "../Source/ZoomiesLaser/Private/Core/Break.h"
#include <cmath>

namespace houses
{
using namespace zbreak;
enum { Siding, Shingle, Trim, Pane, Base };

inline std::vector<Section> sections()
{
	return {{Role::Wall, 0.2f, 350}, {Role::Roof, 0.18f, 300}, {Role::Detail, 0, 0}, {Role::Glass, 0, 0}, {Role::Foundation, 0.3f, 1500}};
}
inline void face(Soup& s, V3 a, V3 b, V3 c, V3 d, uint16_t sec)
{
	const V3 n = unit(cross(b - a, c - a));
	const V3 along = unit(b - a), up = cross(n, along);
	auto v = [&](V3 p) { Vertex x; x.p = p; x.n = n; x.u = dot(p, along); x.v = dot(p, up); return x; };
	s.push_back({v(a), v(b), v(c), sec});
	s.push_back({v(a), v(c), v(d), sec});
}
// A wall with real openings: a reveal, and a pane at the back of it.
inline void wall(Soup& s, V3 a, V3 b, float h, float storey, float bay)
{
	const float len = length(b - a);
	const V3 e = unit(b - a), up{0, 0, 1}, in = cross(up, e);
	const int nx = std::max(1, int(len / bay)), nz = std::max(1, int(h / storey + 0.2f));
	auto at = [&](float x, float z, float d = 0) { return a + e * x + up * z + in * d; };
	for (int j = 0; j < nz; j++)
		for (int i = 0; i < nx; i++)
		{
			const float x0 = len * float(i) / float(nx), x1 = len * float(i + 1) / float(nx), z0 = h * float(j) / float(nz), z1 = h * float(j + 1) / float(nz);
			const float m = (x0 + x1) / 2, w0 = m - 0.5f, w1 = m + 0.5f, l0 = z0 + 0.9f, l1 = z0 + 2.2f, d = 0.12f;
			face(s, at(x0, z0), at(x1, z0), at(x1, l0), at(x0, l0), Siding);
			face(s, at(x0, l1), at(x1, l1), at(x1, z1), at(x0, z1), Siding);
			face(s, at(x0, l0), at(w0, l0), at(w0, l1), at(x0, l1), Siding);
			face(s, at(w1, l0), at(x1, l0), at(x1, l1), at(w1, l1), Siding);
			face(s, at(w0, l0, d), at(w1, l0, d), at(w1, l1, d), at(w0, l1, d), Pane);
			face(s, at(w0, l0), at(w1, l0), at(w1, l0, d), at(w0, l0, d), Trim);
			face(s, at(w0, l1, d), at(w1, l1, d), at(w1, l1), at(w0, l1), Trim);
			face(s, at(w0, l0), at(w0, l0, d), at(w0, l1, d), at(w0, l1), Trim);
			face(s, at(w1, l0, d), at(w1, l0), at(w1, l1), at(w1, l1, d), Trim);
		}
}
inline Shape gabled(float w = 13, float d = 9, float h = 5.8f, float rise = 3)
{
	Shape s;
	s.sections = sections();
	s.eave = h;
	s.storey = 2.9f;
	const V3 p[4] = {{0, 0, 0}, {w, 0, 0}, {w, d, 0}, {0, d, 0}};
	for (int i = 0; i < 4; i++) wall(s.skin, p[i], p[(i + 1) % 4], h, 2.9f, 2.6f);
	const float o = 0.4f, y0 = -o, y1 = d + o, drop = rise * o / (d / 2);
	const V3 r0{-o, d / 2, h + rise}, r1{w + o, d / 2, h + rise};
	face(s.skin, {-o, y0, h - drop}, {w + o, y0, h - drop}, r1, r0, Shingle);
	face(s.skin, {w + o, y1, h - drop}, {-o, y1, h - drop}, r0, r1, Shingle);
	auto gable = [&](V3 a, V3 b, V3 c) {
		const V3 n = unit(cross(b - a, c - a));
		auto v = [&](V3 q) { Vertex x; x.p = q; x.n = n; x.u = q.y; x.v = q.z; return x; };
		s.skin.push_back({v(a), v(b), v(c), Siding});
	};
	gable({w, 0, h}, {w, d, h}, {w, d / 2, h + rise});
	gable({0, d, h}, {0, 0, h}, {0, d / 2, h + rise});
	s.footprint = {{{{{0, 0}}, {{w, 0}}, {{w, d}}, {{0, d}}}}};
	return s;
}
inline Shape tower(float w = 40, float d = 30, float h = 160)
{
	Shape s;
	s.sections = sections();
	s.eave = h;
	s.storey = 4;
	const V3 p[4] = {{0, 0, 0}, {w, 0, 0}, {w, d, 0}, {0, d, 0}};
	for (int i = 0; i < 4; i++) wall(s.skin, p[i], p[(i + 1) % 4], h, 4, 4);
	face(s.skin, {0, 0, h}, {w, 0, h}, {w, d, h}, {0, d, h}, Shingle);
	s.footprint = {{{{{0, 0}}, {{w, 0}}, {{w, d}}, {{0, d}}}}};
	return s;
}
// Narrower from half its height, off centre, with a terrace.
inline Shape stepped(float w = 40, float d = 30, float h = 160)
{
	Shape s;
	s.sections = sections();
	s.eave = h;
	s.storey = 4;
	const auto box = [&](float x0, float y0, float x1, float y1, float from, float to) {
		const V3 p[4] = {{x0, y0, from}, {x1, y0, from}, {x1, y1, from}, {x0, y1, from}};
		for (int i = 0; i < 4; i++) wall(s.skin, p[i], p[(i + 1) % 4], to - from, 4, 4);
		face(s.skin, {x0, y0, to}, {x1, y0, to}, {x1, y1, to}, {x0, y1, to}, Shingle);
	};
	box(0, 0, w, d, 0, h / 2);
	box(4, 6, 20, 22, h / 2, h);
	s.footprint = {{{{{0, 0}}, {{w, 0}}, {{w, d}}, {{0, d}}}}};
	return s;
}
} // namespace houses
