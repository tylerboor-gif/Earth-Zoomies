#include "Break.h"
#include "Debris.h"
#include <algorithm>
#include <cmath>
#include <map>
#include <unordered_map>

namespace zbreak
{
float length(V3 a) { return std::sqrt(dot(a, a)); }
V3 unit(V3 a, V3 fallback)
{
	const float l = length(a);
	return l > 1e-12f ? a * (1 / l) : fallback;
}

uint64_t Dice::next()
{
	uint64_t z = (s += 0x9E3779B97F4A7C15ull);
	z = (z ^ (z >> 30)) * 0xBF58476D1CE4E5B9ull;
	z = (z ^ (z >> 27)) * 0x94D049BB133111EBull;
	return z ^ (z >> 31);
}
float Land::at(float px, float py, float otherwise) const
{
	if (nx < 2 || ny < 2 || z.size() < size_t(nx * ny)) return otherwise;
	const float fx = std::clamp((px - x) / step, 0.0f, float(nx) - 1.001f), fy = std::clamp((py - y) / step, 0.0f, float(ny) - 1.001f);
	const int i = int(fx), j = int(fy);
	const float u = fx - float(i), v = fy - float(j);
	const float* p = &z[size_t(j * nx + i)];
	return (p[0] * (1 - u) + p[1] * u) * (1 - v) + (p[nx] * (1 - u) + p[nx + 1] * u) * v;
}

float Dice::in(float lo, float hi) { return lo + (hi - lo) * float(next() >> 40) * (1.0f / 16777216.0f); }

// One polygon of a triangle being cut. Each edge remembers which point's
// border made it: -1 for an edge of the triangle itself.
struct Poly
{
	std::vector<Vertex> v;
	std::vector<int> tag; // edge i runs from v[i] to v[i + 1]
	V3 n;
	uint16_t section = 0;
};
struct Raw
{
	std::vector<Poly> polys;
};

namespace breakdetail
{
constexpr int Uncut = -1;
constexpr int Rest = -2;  // borders on what stays, so it needs a broken edge
constexpr int Seam = -3;  // a cut inside one piece

V3 faceNormal(const Tri& t) { return unit(cross(t.b.p - t.a.p, t.c.p - t.a.p)); }
float areaOf(const Tri& t) { return 0.5f * length(cross(t.b.p - t.a.p, t.c.p - t.a.p)); }

Vertex mix(const Vertex& a, const Vertex& b, float t)
{
	Vertex r;
	r.p = a.p + (b.p - a.p) * t;
	r.n = unit(a.n + (b.n - a.n) * t, a.n);
	r.u = a.u + (b.u - a.u) * t;
	r.v = a.v + (b.v - a.v) * t;
	r.s = a.s + (b.s - a.s) * t; // exact where both are the same
	r.t = a.t + (b.t - a.t) * t;
	for (size_t i = 0; i < 4; i++) r.c[i] = a.c[i] + (b.c[i] - a.c[i]) * t;
	return r;
}

float areaOf(const Poly& p)
{
	V3 sum;
	for (size_t i = 1; i + 1 < p.v.size(); i++) sum = sum + cross(p.v[i].p - p.v[0].p, p.v[i + 1].p - p.v[0].p);
	return 0.5f * length(sum);
}

// Keeps the side nearer to `mine` than to `other` in `in`, the rest in `out`.
void split(const Poly& p, V3 mine, V3 other, int tag, Poly& in, Poly& out)
{
	const V3 d = other - mine;
	const float w = dot(d, (mine + other) * 0.5f);
	const float eps = 1e-4f * length(d);
	in.v.clear(); in.tag.clear(); out.v.clear(); out.tag.clear();
	in.n = out.n = p.n;
	in.section = out.section = p.section;
	const size_t n = p.v.size();
	std::vector<float> h(n);
	bool some = false, others = false;
	for (size_t i = 0; i < n; i++)
	{
		h[i] = dot(d, p.v[i].p) - w;
		if (std::fabs(h[i]) < eps) h[i] = 0;
		some |= h[i] < 0;
		others |= h[i] > 0;
	}
	if (!others) { in = p; return; }
	if (!some) { out = p; return; }
	for (size_t i = 0; i < n; i++)
	{
		const size_t j = (i + 1) % n;
		const Vertex& a = p.v[i];
		if (h[i] <= 0)
		{
			in.v.push_back(a);
			// From the border outwards, the edge that follows runs along the border.
			in.tag.push_back(h[i] == 0 && h[j] > 0 ? tag : p.tag[i]);
		}
		if (h[i] >= 0)
		{
			out.v.push_back(a);
			out.tag.push_back(h[i] == 0 && h[j] < 0 ? Seam : p.tag[i]);
		}
		if ((h[i] < 0 && h[j] > 0) || (h[i] > 0 && h[j] < 0))
		{
			// Always from the same end, so neighbours get the same point.
			const Vertex cut = h[i] < h[j] ? mix(a, p.v[j], h[i] / (h[i] - h[j])) : mix(p.v[j], a, h[j] / (h[j] - h[i]));
			in.v.push_back(cut);
			in.tag.push_back(h[i] < 0 ? tag : p.tag[i]);
			out.v.push_back(cut);
			out.tag.push_back(h[i] > 0 ? Seam : p.tag[i]);
		}
	}
}

// A point of the polygon's own flat picture, inside it or a little beyond.
Vertex onto(const Poly& p, V3 at)
{
	size_t best = 1;
	float most = -1;
	for (size_t i = 1; i + 1 < p.v.size(); i++)
	{
		const float a = length(cross(p.v[i].p - p.v[0].p, p.v[i + 1].p - p.v[0].p));
		if (a > most) { most = a; best = i; }
	}
	const Vertex &a = p.v[0], &b = p.v[best], &c = p.v[best + 1];
	const V3 n = cross(b.p - a.p, c.p - a.p);
	const float all = std::max(1e-12f, dot(n, n));
	const float y = dot(cross(at - a.p, c.p - a.p), n) / all, z = dot(cross(b.p - a.p, at - a.p), n) / all;
	const auto blend = [&](float i, float j, float k) { return i + (j - i) * y + (k - i) * z; }; // exact where all are the same
	Vertex r;
	r.p = at;
	r.n = p.n;
	r.u = blend(a.u, b.u, c.u);
	r.v = blend(a.v, b.v, c.v);
	r.s = blend(a.s, b.s, c.s);
	r.t = blend(a.t, b.t, c.t);
	for (size_t i = 0; i < 4; i++) r.c[i] = std::clamp(blend(a.c[i], b.c[i], c.c[i]), 0.0f, 1.0f);
	return r;
}

void emit(const Poly& p, Soup& to)
{
	for (size_t i = 1; i + 1 < p.v.size(); i++)
	{
		Tri t{p.v[0], p.v[i], p.v[i + 1], p.section};
		if (areaOf(t) > 1e-6f) to.push_back(t);
	}
}

// A flat four-cornered face looking towards `want`.
void quad(V3 a, V3 b, V3 c, V3 d, V3 want, uint16_t section, Soup& to)
{
	if (dot(cross(b - a, c - a), want) < 0) std::swap(b, d);
	const V3 n = unit(cross(b - a, c - a), want);
	const V3 along = unit(b - a);
	const V3 up = cross(n, along);
	auto corner = [&](V3 p) {
		Vertex x;
		x.p = p;
		x.n = n;
		x.u = dot(p, along);
		x.v = dot(p, up);
		return x;
	};
	Tri one{corner(a), corner(b), corner(c), section}, two{corner(a), corner(c), corner(d), section};
	if (areaOf(one) > 1e-6f) to.push_back(one);
	if (areaOf(two) > 1e-6f) to.push_back(two);
}

// The faces that were added last get what they are made of.
void paint(Soup& soup, size_t from, Stuff stuff, Tint tint)
{
	for (size_t i = from; i < soup.size(); i++)
		for (Vertex* v : {&soup[i].a, &soup[i].b, &soup[i].c}) v->c = {{tint[0], tint[1], tint[2], alphaOf(stuff)}};
}
bool thick(Role r) { return r == Role::Wall || r == Role::Roof || r == Role::Foundation || r == Role::Floor; }
// Boards on a frame with something soft between them, rather than one thick slab.
bool framed(const Section& s) { return s.density <= 1000 && s.thickness > 0.07f; }
constexpr float Boards = 0.035f; // what is nailed to the frame, metres
bool bearing(Role r) { return r == Role::Wall || r == Role::Foundation; }

struct Key3
{
	int x, y, z;
	bool operator==(const Key3& o) const { return x == o.x && y == o.y && z == o.z; }
	bool operator<(const Key3& o) const { return x != o.x ? x < o.x : y != o.y ? y < o.y : z < o.z; }
};
struct HashKey3
{
	size_t operator()(const Key3& k) const
	{
		return size_t(uint64_t(uint32_t(k.x)) * 73856093u ^ uint64_t(uint32_t(k.y)) * 19349663u ^ uint64_t(uint32_t(k.z)) * 83492791u);
	}
};
Key3 weld(V3 p, float size) { return {int(std::lround(p.x / size)), int(std::lround(p.y / size)), int(std::lround(p.z / size))}; }

void grow(V3& lo, V3& hi, V3 p)
{
	lo = {std::min(lo.x, p.x), std::min(lo.y, p.y), std::min(lo.z, p.z)};
	hi = {std::max(hi.x, p.x), std::max(hi.y, p.y), std::max(hi.z, p.z)};
}
void bounds(const Soup& soup, V3& lo, V3& hi)
{
	lo = {1e9f, 1e9f, 1e9f};
	hi = {-1e9f, -1e9f, -1e9f};
	for (const Tri& t : soup) { grow(lo, hi, t.a.p); grow(lo, hi, t.b.p); grow(lo, hi, t.c.p); }
}

float cross2(std::array<float, 2> a, std::array<float, 2> b, std::array<float, 2> c)
{
	return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
}
float signedArea(const std::vector<std::array<float, 2>>& p)
{
	float s = 0;
	for (size_t i = 0; i < p.size(); i++)
	{
		const auto& a = p[i];
		const auto& b = p[(i + 1) % p.size()];
		s += a[0] * b[1] - b[0] * a[1];
	}
	return s / 2;
}

// Moves an outline inwards (to the left of its edges).
bool inset(const Loop& from, float by, Loop& to)
{
	const size_t n = from.at.size();
	to.at.clear();
	for (size_t i = 0; i < n; i++)
	{
		const auto &a = from.at[(i + n - 1) % n], &b = from.at[i], &c = from.at[(i + 1) % n];
		const V3 e = unit({b[0] - a[0], b[1] - a[1], 0}, {1, 0, 0}), f = unit({c[0] - b[0], c[1] - b[1], 0}, {1, 0, 0});
		const V3 m = V3{-e.y - f.y, e.x + f.x, 0};
		const float q = 1 + dot(e, f);
		const V3 d = m * (by / std::max(q, 0.25f));
		to.at.push_back({{b[0] + d.x, b[1] + d.y}});
	}
	const float was = signedArea(from.at), is = signedArea(to.at);
	return was * is > 0 && std::fabs(is) > 1 && (was > 0 ? is < was : true);
}
} // namespace breakdetail
using namespace breakdetail;

bool triangulate(const std::vector<Loop>& loops, std::vector<std::array<float, 2>>& points, std::vector<int>& indices)
{
	points.clear();
	indices.clear();
	if (loops.empty() || loops[0].at.size() < 3) return false;
	std::vector<std::array<float, 2>> ring = loops[0].at;
	if (signedArea(ring) < 0) std::reverse(ring.begin(), ring.end());
	// Joins each hole to the outline by a double edge, rightmost hole first.
	std::vector<std::vector<std::array<float, 2>>> holes;
	for (size_t i = 1; i < loops.size(); i++)
	{
		if (loops[i].at.size() < 3) continue;
		holes.push_back(loops[i].at);
		if (signedArea(holes.back()) > 0) std::reverse(holes.back().begin(), holes.back().end());
	}
	auto right = [](const std::vector<std::array<float, 2>>& h) {
		return size_t(std::max_element(h.begin(), h.end(), [](const auto& a, const auto& b) { return a[0] < b[0]; }) - h.begin());
	};
	std::sort(holes.begin(), holes.end(), [&](const auto& a, const auto& b) { return a[right(a)][0] > b[right(b)][0]; });
	auto crosses = [](std::array<float, 2> a, std::array<float, 2> b, std::array<float, 2> c, std::array<float, 2> d) {
		return cross2(a, b, c) * cross2(a, b, d) < 0 && cross2(c, d, a) * cross2(c, d, b) < 0;
	};
	for (const auto& h : holes)
	{
		const size_t s = right(h);
		int best = -1;
		float near = 1e18f;
		for (size_t i = 0; i < ring.size(); i++)
		{
			const float dx = ring[i][0] - h[s][0], dy = ring[i][1] - h[s][1], q = dx * dx + dy * dy;
			if (q >= near) continue;
			bool clear = true;
			for (size_t k = 0; k < ring.size() && clear; k++) clear = !crosses(h[s], ring[i], ring[k], ring[(k + 1) % ring.size()]);
			for (size_t k = 0; k < h.size() && clear; k++) clear = !crosses(h[s], ring[i], h[k], h[(k + 1) % h.size()]);
			if (clear) { best = int(i); near = q; }
		}
		if (best < 0) return false;
		std::vector<std::array<float, 2>> joined(ring.begin(), ring.begin() + best + 1);
		for (size_t k = 0; k <= h.size(); k++) joined.push_back(h[(s + k) % h.size()]);
		joined.insert(joined.end(), ring.begin() + best, ring.end());
		ring.swap(joined);
	}
	points = ring;
	std::vector<int> todo(ring.size());
	for (size_t i = 0; i < todo.size(); i++) todo[i] = int(i);
	while (todo.size() > 3)
	{
		bool cut = false;
		const size_t n = todo.size();
		for (size_t i = 0; i < n && !cut; i++)
		{
			const int ia = todo[(i + n - 1) % n], ib = todo[i], ic = todo[(i + 1) % n];
			const auto &a = ring[size_t(ia)], &b = ring[size_t(ib)], &c = ring[size_t(ic)];
			const float turn = cross2(a, b, c);
			if (turn < -1e-6f) continue;
			bool ear = true;
			if (turn > 1e-6f)
				for (int k : todo)
				{
					const auto& q = ring[size_t(k)];
					if (q == a || q == b || q == c) continue;
					if (cross2(a, b, q) >= 0 && cross2(b, c, q) >= 0 && cross2(c, a, q) >= 0) { ear = false; break; }
				}
			if (!ear) continue;
			if (turn > 1e-6f) indices.insert(indices.end(), {ia, ib, ic});
			todo.erase(todo.begin() + long(i));
			cut = true;
		}
		if (!cut) return false;
	}
	indices.insert(indices.end(), {todo[0], todo[1], todo[2]});
	return true;
}

Building::Building(const Shape& shape) : parts(shape.sections), base(shape.base), eave(shape.eave), storey(std::max(2.2f, shape.storey)), land(shape.land)
{
	Soup soup;
	soup.reserve(shape.skin.size() * 2);
	for (Tri t : shape.skin)
	{
		if (t.section >= parts.size() || areaOf(t) < 1e-7f) continue;
		// Trust the normals about which side is outside.
		if (dot(faceNormal(t), t.a.n + t.b.n + t.c.n) < 0) std::swap(t.b, t.c);
		soup.push_back(t);
	}
	auto add = [&](Role role, float thickness, float density) {
		Section s;
		s.role = role;
		s.thickness = thickness;
		s.density = density;
		parts.push_back(s);
		return uint16_t(parts.size() - 1);
	};
	rim = add(Role::Rim, 0, 0);
	lining = add(Role::Lining, 0, 0);
	floorTop = add(Role::Floor, 0.22f, 500);
	floorUnder = add(Role::FloorUnder, 0, 0);
	grit = add(Role::Grit, 0, 0);
	debris = add(Role::Debris, 0, 0);
	inner = add(Role::Floor, Partition, 350);
	{
		// What its walls are made of decides what lies about when they break.
		double all = 0, heavy = 0, seen = 0, paint[3] = {};
		for (const Tri& t : soup)
		{
			const Section& s = parts[t.section];
			if (s.role != Role::Wall) continue;
			const double a = areaOf(t);
			all += a;
			if (s.density > 1000) heavy += a;
			if (!s.painted) continue;
			seen += a;
			for (size_t k = 0; k < 3; k++) paint[k] += a * double(t.a.c[k] + t.b.c[k] + t.c.c[k]) / 3;
		}
		masonry = heavy > all * 0.5;
		if (masonry) wallTint = {{0.66f, 0.42f, 0.34f}};
		if (seen > all * 0.3)
			for (size_t k = 0; k < 3; k++) wallTint[k] = float(paint[k] / seen);
	}
	bounds(soup, lo, hi);
	if (soup.empty()) { lo = hi = {}; return; }
	if (!shape.footprint.empty() && shape.footprint[0].at.size() >= 3) outline = shape.footprint[0].at;
	else outline = {{{lo.x, lo.y}}, {{hi.x, lo.y}}, {{hi.x, hi.y}}, {{lo.x, hi.y}}};
	if (eave <= base) eave = hi.z;
	findTops(soup, shape.footprint);
	addLining(soup);
	addFloors(soup, shape.footprint);
	addRooms(soup);

	const V3 size = hi - lo;
	cell = std::max(0.6f, std::max(size.x, std::max(size.y, size.z)) / 64);
	// Only the blocks that a hit touches are drawn again, so keep them small,
	// but not so many that each costs a draw.
	float edge = 8;
	std::map<Key3, size_t> where;
	for (;; edge *= 1.5f)
	{
		where.clear();
		for (const Tri& t : soup)
		{
			const V3 m = (t.a.p + t.b.p + t.c.p) * (1 / 3.0f) - lo;
			where.emplace(Key3{int(m.x / edge), int(m.y / edge), int(m.z / edge)}, 0);
		}
		if (where.size() <= 48) break;
	}
	size_t count = 0;
	for (auto& w : where) w.second = count++;
	pieces.resize(count);
	for (const Tri& t : soup)
	{
		const V3 m = (t.a.p + t.b.p + t.c.p) * (1 / 3.0f) - lo;
		pieces[where[Key3{int(m.x / edge), int(m.y / edge), int(m.z / edge)}]].soup.push_back(t);
	}
	refresh();
	whole = left;
	limit = std::max(MaxTriangles, triangles() * 2); // clapboards of real geometry are many before the first hit
}

// Each inner corner lies one wall thickness behind every face that meets there.
void Building::addLining(Soup& soup) const
{
	std::unordered_map<Key3, std::vector<std::pair<V3, float>>, HashKey3> faces;
	const size_t n = soup.size();
	auto lined = [&](const Tri& t) { const Role r = parts[t.section].role; return r == Role::Wall || r == Role::Roof; };
	for (size_t i = 0; i < n; i++)
	{
		if (!lined(soup[i])) continue;
		const V3 f = faceNormal(soup[i]);
		const float t = parts[soup[i].section].thickness;
		for (const Vertex* v : {&soup[i].a, &soup[i].b, &soup[i].c})
		{
			auto& list = faces[weld(v->p, 0.01f)];
			bool known = false;
			for (const auto& k : list) known |= dot(k.first, f) > 0.999f;
			if (!known && list.size() < 6) list.push_back({f, t});
		}
	}
	auto inside = [&](const Vertex& v, V3 f, float t) {
		V3 d;
		const auto& list = faces[weld(v.p, 0.01f)];
		for (int k = 0; k < 24; k++)
			for (const auto& p : list) d = d - p.first * (dot(p.first, d) + p.second);
		const float far = length(d);
		// Corners that cannot be solved, such as two back-to-back faces.
		if (far > t * 4 || std::fabs(dot(d, f) + t) > t * 0.3f) d = f * -t;
		Vertex r = v;
		r.p = v.p + d;
		r.n = f * -1;
		// Painted plaster, measured in metres.
		const float flat = std::sqrt(f.x * f.x + f.y * f.y);
		r.u = flat > 0.3f ? (r.p.y * f.x - r.p.x * f.y) / flat : r.p.x;
		r.v = flat > 0.3f ? r.p.z : r.p.y;
		r.c = {{0.86f, 0.84f, 0.78f, alphaOf(Stuff::Plaster)}};
		return r;
	};
	for (size_t i = 0; i < n; i++)
	{
		if (!lined(soup[i])) continue;
		const Tri t = soup[i];
		const V3 f = faceNormal(t);
		const float w = parts[t.section].thickness;
		Tri in{inside(t.a, f, w), inside(t.c, f, w), inside(t.b, f, w), lining};
		// Narrow faces turn over when moved in; they have no inside.
		if (areaOf(in) > 1e-5f && dot(faceNormal(in), f) < -0.9f) soup.push_back(in);
	}
}

bool Tops::narrower(float z) const
{
	int all = 0, there = 0;
	for (size_t i = 0; i < high.size(); i++)
		if (in[i]) { all++; there += high[i] > z - 0.35f; }
	return there < all * 0.97f;
}

std::vector<float> Tops::depth(float z) const
{
	std::vector<float> far(high.size());
	const auto at = [&](int i, int j) { return i < 0 || j < 0 || i >= nx || j >= ny ? 0.0f : far[size_t(j * nx + i)]; };
	for (size_t i = 0; i < far.size(); i++) far[i] = in[i] && high[i] > z + 0.3f ? 1e9f : 0;
	const float side = step, slant = step * 1.414f;
	for (int j = 0; j < ny; j++)
		for (int i = 0; i < nx; i++)
		{
			float& f = far[size_t(j * nx + i)];
			f = std::min({f, at(i - 1, j) + side, at(i, j - 1) + side, at(i - 1, j - 1) + slant, at(i + 1, j - 1) + slant});
		}
	for (int j = ny - 1; j >= 0; j--)
		for (int i = nx - 1; i >= 0; i--)
		{
			float& f = far[size_t(j * nx + i)];
			f = std::min({f, at(i + 1, j) + side, at(i, j + 1) + side, at(i + 1, j + 1) + slant, at(i - 1, j + 1) + slant});
		}
	return far;
}

void Building::findTops(const Soup& soup, const std::vector<Loop>& loops)
{
	tops = {};
	if (loops.empty() || loops[0].at.size() < 3) return;
	const auto& ring = loops[0].at;
	float most = 0;
	for (size_t i = 0; i < ring.size(); i++)
	{
		const auto &p = ring[i], &q = ring[(i + 1) % ring.size()];
		const float x = q[0] - p[0], y = q[1] - p[1], len = std::hypot(x, y);
		if (len > most) { most = len; tops.dx = x / len; tops.dy = y / len; }
	}
	if (most <= 0) return;
	const auto along = [&](float x, float y) { return std::array<float, 2>{{x * tops.dx + y * tops.dy, y * tops.dx - x * tops.dy}}; };
	std::array<float, 2> a{{1e9f, 1e9f}}, z{{-1e9f, -1e9f}};
	for (const auto& p : ring)
	{
		const auto q = along(p[0], p[1]);
		for (size_t k = 0; k < 2; k++) { a[k] = std::min(a[k], q[k]); z[k] = std::max(z[k], q[k]); }
	}
	tops.step = std::max(0.3f, std::max(z[0] - a[0], z[1] - a[1]) / 110);
	tops.ox = a[0] * tops.dx - a[1] * tops.dy;
	tops.oy = a[0] * tops.dy + a[1] * tops.dx;
	tops.nx = int((z[0] - a[0]) / tops.step) + 1;
	tops.ny = int((z[1] - a[1]) / tops.step) + 1;
	tops.high.assign(size_t(tops.nx * tops.ny), -1e9f);
	tops.in.assign(tops.high.size(), 0);
	for (const Tri& t : soup)
	{
		const Role role = parts[t.section].role;
		if ((role != Role::Roof && role != Role::Wall) || std::fabs(faceNormal(t).z) < 0.2f) continue;
		std::array<float, 2> c[3];
		const V3 p[3] = {t.a.p, t.b.p, t.c.p};
		for (size_t k = 0; k < 3; k++) { c[k] = along(p[k].x, p[k].y); c[k][0] = (c[k][0] - a[0]) / tops.step - 0.5f; c[k][1] = (c[k][1] - a[1]) / tops.step - 0.5f; }
		const float all = cross2(c[0], c[1], c[2]);
		if (std::fabs(all) < 1e-9f) continue;
		const int i0 = std::max(0, int(std::ceil(std::min({c[0][0], c[1][0], c[2][0]}) - 0.01f))), i1 = std::min(tops.nx - 1, int(std::floor(std::max({c[0][0], c[1][0], c[2][0]}) + 0.01f)));
		const int j0 = std::max(0, int(std::ceil(std::min({c[0][1], c[1][1], c[2][1]}) - 0.01f))), j1 = std::min(tops.ny - 1, int(std::floor(std::max({c[0][1], c[1][1], c[2][1]}) + 0.01f)));
		for (int j = j0; j <= j1; j++)
			for (int i = i0; i <= i1; i++)
			{
				const std::array<float, 2> q{{float(i), float(j)}};
				const float u = cross2(c[1], c[2], q) / all, v = cross2(c[2], c[0], q) / all, w = 1 - u - v;
				if (u < -0.001f || v < -0.001f || w < -0.001f) continue;
				float& h = tops.high[size_t(j * tops.nx + i)];
				h = std::max(h, p[0].z * u + p[1].z * v + p[2].z * w);
			}
	}
	int all = 0, roofed = 0;
	for (int j = 0; j < tops.ny; j++)
		for (int i = 0; i < tops.nx; i++)
		{
			const V3 m = tops.middle(i, j);
			bool in = false;
			for (const Loop& loop : loops)
				for (size_t k = 0, l = loop.at.size() - 1; k < loop.at.size(); l = k++)
				{
					const auto &p = loop.at[k], &q = loop.at[l];
					if ((p[1] > m.y) != (q[1] > m.y) && m.x < (q[0] - p[0]) * (m.y - p[1]) / (q[1] - p[1]) + p[0]) in = !in;
				}
			const size_t at = size_t(j * tops.nx + i);
			tops.in[at] = in;
			all += in;
			roofed += in && tops.high[at] > base + 1;
		}
	// Without a whole roof there is nothing to go by.
	if (roofed < all * 0.6f) { tops = {}; return; }
	// Seams take the height of what is on both sides of them.
	// A wider gap is real: some outlines take in ground on which nothing stands.
	const std::vector<float> known = tops.high;
	const auto near = [&](int i, int j, int x, int y) {
		float h = -1e9f;
		for (int k = 1; k <= 2; k++)
		{
			const int u = i + x * k, v = j + y * k;
			if (u >= 0 && v >= 0 && u < tops.nx && v < tops.ny) h = std::max(h, known[size_t(v * tops.nx + u)]);
		}
		return h;
	};
	for (int j = 0; j < tops.ny && roofed < all; j++)
		for (int i = 0; i < tops.nx; i++)
		{
			const size_t at = size_t(j * tops.nx + i);
			if (tops.in[at] && known[at] <= base + 1) tops.high[at] = std::max(std::min(near(i, j, -1, 0), near(i, j, 1, 0)), std::min(near(i, j, 0, -1), near(i, j, 0, 1)));
		}
}

void Building::addFloors(Soup& soup, const std::vector<Loop>& loops) const
{
	if (loops.empty() || loops[0].at.size() < 3) return;
	float wall = 0.2f;
	for (const Section& s : parts)
		if (s.role == Role::Wall) { wall = s.thickness; break; }
	std::vector<Loop> in;
	for (size_t i = 0; i < loops.size(); i++)
	{
		Loop from = loops[i], to;
		if (from.at.size() < 3) continue;
		// Outline counter-clockwise, holes clockwise: inwards is then left for both.
		if ((signedArea(from.at) > 0) != (i == 0)) std::reverse(from.at.begin(), from.at.end());
		if (!inset(from, wall + 0.01f, to))
		{
			if (i == 0) return;
			to = from;
		}
		in.push_back(to);
	}
	std::vector<std::array<float, 2>> p;
	std::vector<int> k;
	if (!triangulate(in, p, k)) return;
	const float slab = parts[floorTop].thickness;
	const int levels = std::min(200, int((eave - base + 0.3f) / storey));
	std::vector<std::array<int, 4>> parts2; // of a floor smaller than the outline: rectangles of the grid
	size_t before = 0;
	for (int l = 0; l <= levels; l++)
	{
		const float z = base + float(l) * storey + (l == 0 ? 0.05f : 0.0f);
		if (z > eave + 0.05f) break;
		if (l > 0 && tops.any() && tops.narrower(z))
		{
			const std::vector<float> far = tops.depth(z);
			std::vector<uint8_t> open(far.size());
			size_t count = 0;
			for (size_t i = 0; i < far.size(); i++) count += open[i] = far[i] > std::max(wall, tops.step * 1.5f);
			if (count != before)
			{
				before = count;
				parts2.clear();
				const auto free = [&](int i, int j) { return open[size_t(j * tops.nx + i)] != 0; };
				for (int j = 0; j < tops.ny; j++)
					for (int i = 0; i < tops.nx; i++)
					{
						if (!free(i, j)) continue;
						int i1 = i, j1 = j;
						while (i1 < tops.nx && free(i1, j)) i1++;
						for (bool more = true; more && j1 + 1 < tops.ny;)
						{
							for (int c = i; c < i1 && more; c++) more = free(c, j1 + 1);
							j1 += more;
						}
						for (int n = j; n <= j1; n++)
							for (int c = i; c < i1; c++) open[size_t(n * tops.nx + c)] = 0;
						parts2.push_back({{i, j, i1, j1 + 1}});
					}
			}
			for (const auto& q : parts2)
				for (const bool top : {true, false})
				{
					Vertex v[4];
					for (int c = 0; c < 4; c++)
					{
						v[c].p = tops.corner(float(c == 1 || c == 2 ? q[2] : q[0]) * tops.step, float(c > 1 ? q[3] : q[1]) * tops.step);
						v[c].p.z = top ? z : z - slab;
						v[c].n = {0, 0, top ? 1.0f : -1.0f};
						v[c].u = v[c].p.x;
						v[c].v = v[c].p.y;
						v[c].c = top ? std::array<float, 4>{{0.7f, 0.6f, 0.5f, alphaOf(Stuff::Wood)}} : std::array<float, 4>{{0.86f, 0.85f, 0.82f, alphaOf(Stuff::Plaster)}};
					}
					const int o[6] = {0, top ? 1 : 2, top ? 2 : 1, 0, top ? 2 : 3, top ? 3 : 2};
					for (int c = 0; c < 6; c += 3) soup.push_back(Tri{v[o[c]], v[o[c + 1]], v[o[c + 2]], top ? floorTop : floorUnder});
				}
			continue;
		}
		auto corner = [&](int i, float h, float up) {
			Vertex v;
			v.p = {p[size_t(i)][0], p[size_t(i)][1], h};
			v.n = {0, 0, up};
			v.u = v.p.x;
			v.v = v.p.y;
			v.c = up > 0 ? std::array<float, 4>{{0.7f, 0.6f, 0.5f, alphaOf(Stuff::Wood)}} : std::array<float, 4>{{0.86f, 0.85f, 0.82f, alphaOf(Stuff::Plaster)}};
			return v;
		};
		for (size_t i = 0; i + 2 < k.size(); i += 3)
		{
			soup.push_back(Tri{corner(k[i], z, 1), corner(k[i + 1], z, 1), corner(k[i + 2], z, 1), floorTop});
			if (l > 0) soup.push_back(Tri{corner(k[i], z - slab, -1), corner(k[i + 2], z - slab, -1), corner(k[i + 1], z - slab, -1), floorUnder});
		}
	}
}

// Walls between rooms, with doorways. Without them a hole shows an empty box.
void Building::addRooms(Soup& soup) const
{
	if (!tops.any()) return;
	// A wall on an outline that no roof covers would stand in the garden.
	const size_t most = soup.size() + 12000;
	const float slab = parts[floorTop].thickness, width = float(tops.nx) * tops.step, depth = float(tops.ny) * tops.step;
	const int levels = std::min(200, std::max(1, int((eave - base + 0.3f) / storey)));
	const auto lines = [](float along) { return std::max(1, int(along / 4.6f + 0.5f)); };
	const int nu = lines(width), nv = lines(depth);
	static const Tint Paints[] = {{{0.86f, 0.84f, 0.78f}}, {{0.74f, 0.77f, 0.78f}}, {{0.84f, 0.79f, 0.69f}}, {{0.76f, 0.78f, 0.71f}}, {{0.88f, 0.87f, 0.84f}}, {{0.8f, 0.74f, 0.7f}}};
	for (int l = 0; l < levels && soup.size() < most; l++)
	{
		const float floor = base + float(l) * storey + (l == 0 ? 0.05f : 0.0f), top = std::min(base + float(l + 1) * storey - slab, eave - 0.1f);
		if (top - floor < 1.8f) continue;
		const std::vector<float> far = tops.depth(top + 0.5f); // a steep roof comes down fast
		// Runs along the grid, line after line, first one way and then the other.
		for (const bool across : {false, true})
		{
			const int count = across ? nu : nv, cells = across ? tops.ny : tops.nx, rows = across ? tops.nx : tops.ny;
			for (int k = 1; k < count; k++)
			{
				Dice dice(uint64_t(k * 131 + l * 7919 + across * 17 + int(width * 10)));
				const int row = std::clamp(int((float(k) + dice.in(-0.16f, 0.16f)) * float(rows) / float(count)), 0, rows - 1);
				const auto free = [&](int i) { return i < cells && far[size_t(across ? i * tops.nx + row : row * tops.nx + i)] > std::max(0.3f, tops.step * 1.2f); };
				for (int i = 0; i < cells;)
				{
					if (!free(i)) { i++; continue; }
					int end = i;
					while (free(end)) end++;
					// A doorway in every four metres or so; some rooms open into one another.
					float from = float(i) * tops.step;
					const float till = float(end) * tops.step;
					while (till - from > 0.5f)
					{
						const float len = std::min(till - from, dice.in(1.2f, 4.0f));
						const V3 a = across ? tops.corner((float(row) + 0.5f) * tops.step, from) : tops.corner(from, (float(row) + 0.5f) * tops.step);
						const V3 b = across ? tops.corner((float(row) + 0.5f) * tops.step, from + len) : tops.corner(from + len, (float(row) + 0.5f) * tops.step);
						const V3 up{0, 0, 1}, n = unit(cross(b - a, up)), d = n * (Partition / 2);
						const V3 p = V3{a.x, a.y, floor}, q = V3{b.x, b.y, floor}, high = up * (top - floor);
						const size_t was = soup.size();
						quad(p + d, q + d, q + d + high, p + d + high, n, inner, soup);
						paint(soup, was, Stuff::Plaster, Paints[dice.next() % 6]);
						const size_t back = soup.size();
						quad(p - d, q - d, q - d + high, p - d + high, n * -1, lining, soup);
						paint(soup, back, Stuff::Plaster, Paints[dice.next() % 6]);
						const size_t ends = soup.size();
						quad(p - d, p + d, p + d + high, p - d + high, a - b, lining, soup);
						quad(q - d, q + d, q + d + high, q - d + high, b - a, lining, soup);
						paint(soup, ends, Stuff::Plaster, {{0.9f, 0.89f, 0.86f}});
						from += len + dice.in(0.85f, 1.6f);
					}
					i = end;
				}
			}
		}
	}
}

size_t Building::triangles() const
{
	size_t n = 0;
	for (const Block& b : pieces) n += b.soup.size();
	return n;
}

uint64_t Building::cellOf(V3 p) const
{
	const V3 q = (p - lo) * (1 / cell);
	auto part = [](float f) { return uint64_t(std::clamp(int(std::floor(f)) + 2, 0, 1000)); };
	return part(q.x) | part(q.y) << 20 | part(q.z) << 40;
}

void Building::measure(Block& b) const
{
	const int levels = std::clamp(int(std::ceil((eave - base) / storey - 0.3f)), 1, 200);
	b.slices.assign(size_t(levels), {{0, 0, 0}});
	b.cells.clear();
	bounds(b.soup, b.lo, b.hi);
	if (b.heap) return;
	for (const Tri& t : b.soup)
	{
		const Role r = parts[t.section].role;
		if (!thick(r)) continue;
		if (bearing(r))
		{
			const float a = std::min(t.a.p.z, std::min(t.b.p.z, t.c.p.z)), z = std::max(t.a.p.z, std::max(t.b.p.z, t.c.p.z));
			for (int l = std::max(0, int((a - base) / storey) - 1); l < levels; l++)
			{
				const float h = base + (float(l) + 0.5f) * storey;
				if (h >= z) break;
				if (h < a) continue;
				V3 e[3];
				int found = 0;
				const V3* q[3] = {&t.a.p, &t.b.p, &t.c.p};
				for (int i = 0; i < 3; i++)
				{
					const V3 &from = *q[i], &to = *q[(i + 1) % 3];
					if ((from.z > h) != (to.z > h)) e[found++] = from + (to - from) * ((h - from.z) / (to.z - from.z));
				}
				if (found != 2) continue;
				const float len = length(e[1] - e[0]);
				auto& s = b.slices[size_t(l)];
				s[0] += len;
				s[1] += len * (e[0].x + e[1].x) / 2;
				s[2] += len * (e[0].y + e[1].y) / 2;
			}
		}
		const float longest = std::max(length(t.b.p - t.a.p), std::max(length(t.c.p - t.b.p), length(t.a.p - t.c.p)));
		const int steps = std::clamp(int(std::ceil(longest / (cell * 0.7f))), 1, 400);
		uint64_t before = ~0ull;
		for (int i = 0; i <= steps; i++)
			for (int j = 0; j + i <= steps; j++)
			{
				const float x = float(i) / float(steps), y = float(j) / float(steps);
				const uint64_t c = cellOf(t.a.p + (t.b.p - t.a.p) * x + (t.c.p - t.a.p) * y);
				if (c != before) b.cells.push_back(c);
				before = c;
			}
	}
	std::sort(b.cells.begin(), b.cells.end());
	b.cells.erase(std::unique(b.cells.begin(), b.cells.end()), b.cells.end());
}

void Building::refresh()
{
	for (Block& b : pieces)
		if (b.solid) { measure(b); b.solid = false; }
	left.clear();
	for (const Block& b : pieces)
	{
		if (left.empty()) left.assign(b.slices.size(), {{0, 0, 0}});
		for (size_t i = 0; i < b.slices.size(); i++)
			for (size_t k = 0; k < 3; k++) left[i][k] += b.slices[i][k];
	}
}

float Building::standing(int s) const
{
	if (s < 0 || size_t(s) >= whole.size() || whole[size_t(s)][0] < 0.5f) return 1;
	return left[size_t(s)][0] / whole[size_t(s)][0];
}

void Building::fracture(const Sites& sites, V3 middle, float reach, Result& out, bool fell)
{
	std::vector<Raw> raws(size_t(sites.inner));
	const int all = int(sites.at.size());
	Dice chips(uint64_t(std::fabs(middle.x * 977 + middle.y * 353 + middle.z * 131) * 100) + 3);
	auto nearest = [&](V3 p) {
		int best = 0;
		float d = 1e30f;
		for (int i = 0; i < all; i++)
		{
			const V3 q = sites.at[size_t(i)] - p;
			const float e = dot(q, q);
			if (e < d) { d = e; best = i; }
		}
		return best;
	};
	for (Block& block : pieces)
	{
		if (block.soup.empty()) continue;
		const V3 c{std::clamp(middle.x, block.lo.x, block.hi.x), std::clamp(middle.y, block.lo.y, block.hi.y), std::clamp(middle.z, block.lo.z, block.hi.z)};
		if (length(c - middle) > reach) continue;
		if (block.heap)
		{
			// Too fine to come loose in pieces: it is blown away.
			const size_t was = block.soup.size();
			block.soup.erase(std::remove_if(block.soup.begin(), block.soup.end(), [&](const Tri& t) {
				return nearest((t.a.p + t.b.p + t.c.p) * (1 / 3.0f)) < sites.inner;
			}), block.soup.end());
			if (block.soup.size() != was) block.dirty = block.solid = true;
			continue;
		}
		Soup keep, extra;
		keep.reserve(block.soup.size());
		bool changed = false;
		for (const Tri& t : block.soup)
		{
			V3 tl = t.a.p, th = t.a.p;
			grow(tl, th, t.b.p);
			grow(tl, th, t.c.p);
			const V3 q{std::clamp(middle.x, tl.x, th.x), std::clamp(middle.y, tl.y, th.y), std::clamp(middle.z, tl.z, th.z)};
			if (length(q - middle) > reach) { keep.push_back(t); continue; }
			const Role role = parts[t.section].role;
			Poly start;
			start.v = {t.a, t.b, t.c};
			start.tag = {Uncut, Uncut, Uncut};
			start.n = faceNormal(t);
			start.section = t.section;
			const int na = nearest(t.a.p), nb = nearest(t.b.p), nc = nearest(t.c.p);
			// The space nearest a point is convex, so three corners settle it.
			if (na == nb && nb == nc)
			{
				if (na >= sites.inner) { keep.push_back(t); continue; }
				raws[size_t(na)].polys.push_back(std::move(start));
				changed = true;
				continue;
			}
			std::vector<Poly> rest{std::move(start)}, next;
			bool hit = false;
			for (int i = 0; i < sites.inner && !rest.empty(); i++)
			{
				next.clear();
				for (Poly& p : rest)
				{
					Poly mine = p, in, off;
					std::vector<Poly> cut;
					for (int k = 0; k < all && !mine.v.empty(); k++)
					{
						if (k == i) continue;
						const V3 d = sites.at[size_t(k)] - sites.at[size_t(i)];
						const float w = dot(d, (sites.at[size_t(k)] + sites.at[size_t(i)]) * 0.5f);
						bool inside = true, outside = true;
						for (const Vertex& v : mine.v)
						{
							const float h = dot(d, v.p) - w;
							inside = inside && h <= 0;
							outside = outside && h >= 0;
						}
						if (inside) continue;
						if (outside) { mine.v.clear(); break; }
						split(mine, sites.at[size_t(i)], sites.at[size_t(k)], k < sites.inner ? k : Rest, in, off);
						if (off.v.size() >= 3) cut.push_back(off);
						std::swap(mine, in);
					}
					if (mine.v.size() < 3 || areaOf(mine) < 1e-6f) { next.push_back(std::move(p)); continue; }
					hit = true;
					if (thick(role))
						for (size_t e = 0; e < mine.v.size(); e++)
						{
							if (mine.tag[e] != Rest) continue;
							const V3 a = mine.v[e].p, b = mine.v[(e + 1) % mine.v.size()].p, d = mine.n * -parts[t.section].thickness;
							const V3 in2 = unit(cross(mine.n, b - a));
							cutThrough(a, b, d, in2, parts[t.section], extra);
							teeth(mine, e, in2, fell ? 0.55f : 0.16f, chips, extra);
							if (!fell) fringe(a, b, d, in2, parts[t.section].density, chips, extra);
						}
					raws[size_t(i)].polys.push_back(std::move(mine));
					for (Poly& o : cut) next.push_back(std::move(o));
				}
				rest.swap(next);
			}
			if (!hit) { keep.push_back(t); continue; }
			changed = true;
			for (const Poly& p : rest) emit(p, keep);
		}
		if (!changed) continue;
		keep.insert(keep.end(), extra.begin(), extra.end());
		block.soup.swap(keep);
		block.dirty = block.solid = true;
	}
	if (!fell) bones(raws, chips);
	for (Raw& raw : raws)
		for (const Poly& p : raw.polys)
			if (parts[p.section].role == Role::Glass) out.shards.push_back({p.v[0].p, p.n, areaOf(p)});
	for (Chunk& c : finish(raws, fell)) out.chunks.push_back(std::move(c));
}

Tint Building::broken(const Section& s) const
{
	if (s.density <= 1000) return {{0.62f, 0.57f, 0.5f}};
	return s.role == Role::Wall ? Tint{{wallTint[0] * 0.8f, wallTint[1] * 0.8f, wallTint[2] * 0.8f}} : Tint{{0.6f, 0.58f, 0.54f}};
}

// The cut through a wall: boards outside, plaster inside, and between them what keeps the warmth in.
void Building::cutThrough(V3 a, V3 b, V3 d, V3 out, const Section& s, Soup& to) const
{
	const size_t was = to.size();
	if (!framed(s))
	{
		quad(a, b, b + d, a + d, out, rim, to);
		paint(to, was, s.density > 1000 ? Stuff::Stone : Stuff::Wood, broken(s));
		return;
	}
	const V3 outer = d * (Boards / s.thickness), inside = d * (1 - 0.018f / s.thickness);
	quad(a, b, b + outer, a + outer, out, rim, to);
	paint(to, was, Stuff::Wood, {{0.9f, 0.78f, 0.6f}});
	const size_t soft = to.size();
	// Lies back a little, so that the boards throw a shadow on it.
	const V3 back = out * -0.05f;
	quad(a + outer, b + outer, b + inside + back, a + inside + back, out, rim, to);
	paint(to, soft, Stuff::Plain, s.role == Role::Floor ? Tint{{0.2f, 0.17f, 0.14f}} : Tint{{0.5f, 0.4f, 0.25f}});
	const size_t white = to.size();
	quad(a + inside + back, b + inside + back, b + d, a + d, out, rim, to);
	paint(to, white, Stuff::Plaster, {{0.92f, 0.9f, 0.86f}});
}

// Nothing tears along a ruler. Scraps of the skin reach out beyond the cut; what they measure depends on where they are,
// so that neighbours fit together. Step: about how wide a scrap is, metres.
void Building::teeth(const Poly& p, size_t e, V3 out, float step, Dice& d, Soup& to) const
{
	const Section& s = parts[p.section];
	const V3 a = p.v[e].p, b = p.v[(e + 1) % p.v.size()].p, edge = b - a;
	const float len = length(edge);
	if (len < 0.03f || areaOf(p) < 1e-4f) return;
	const bool stone = s.density > 1000;
	const float most = stone ? 0.13f : 0.34f;
	const V3 back = p.n * -(framed(s) ? Boards : s.thickness);
	const auto far = [&](V3 at) {
		const float n = noise(at.x * 3.7f + at.z * 2.9f + 11, at.y * 3.7f - at.z * 3.3f + 5, 77), m = noise(at.x * 9.1f - at.z * 7.3f, at.y * 9.1f + at.z * 8.7f, 78);
		return most * std::max(0.02f, n * n * 0.9f + (m - 0.5f) * 0.45f);
	};
	const int count = std::clamp(int(len / step + 0.5f), 1, 24);
	V3 from = a, tip = a + out * far(a);
	for (int i = 1; i <= count; i++)
	{
		const V3 till = i == count ? b : a + edge * ((float(i) + d.in(-0.35f, 0.35f)) / float(count));
		// Boards and shingles end square as often as in a slant.
		const V3 end = d.in(0, 1) < 0.45f ? till + out * std::max(0.01f, dot(tip - from, out)) : till + out * far(till);
		Poly scrap;
		scrap.n = p.n;
		scrap.section = p.section;
		scrap.v = {onto(p, from), onto(p, till), onto(p, end), onto(p, tip)};
		if (dot(cross(till - from, tip - from), p.n) < 0) std::reverse(scrap.v.begin(), scrap.v.end());
		emit(scrap, to);
		const size_t was = to.size();
		quad(from + back, till + back, end + back, tip + back, p.n * -1, rim, to);
		quad(tip, end, end + back, tip + back, out, rim, to);
		paint(to, was, stone ? Stuff::Stone : Stuff::Wood, stone ? broken(s) : Tint{{0.85f, 0.74f, 0.57f}});
		from = till;
		tip = i == count ? end : till + out * far(till);
	}
}

// What the boards were nailed to. In the hole some of it still spans from edge to edge, the rest has snapped and hangs.
void Building::bones(const std::vector<Raw>& raws, Dice& d)
{
	struct Plane { V3 n; float at; const Section* s; std::vector<const Poly*> polys; float area; };
	std::vector<Plane> planes;
	for (const Raw& raw : raws)
		for (const Poly& p : raw.polys)
		{
			const Section& s = parts[p.section];
			if (!thick(s.role) || !framed(s)) continue;
			const float at = dot(p.v[0].p, p.n);
			Plane* mine = nullptr;
			for (Plane& k : planes)
				if (dot(k.n, p.n) > 0.99f && std::fabs(k.at - at) < 0.06f) mine = &k;
			if (!mine)
			{
				if (planes.size() >= 24) continue;
				planes.push_back({p.n, at, &s, {}, 0});
				mine = &planes.back();
			}
			mine->polys.push_back(&p);
			mine->area += areaOf(p);
		}
	Soup made;
	Debris bits{made, debris, d};
	for (const Plane& k : planes)
	{
		if (k.area < 0.35f) continue;
		// Up the wall and up the slope of the roof; on the flat across the building.
		const V3 run = std::fabs(k.n.z) > 0.97f ? unit(V3{-tops.dy, tops.dx, 0} - k.n * dot(k.n, V3{-tops.dy, tops.dx, 0})) : unit(V3{0, 0, 1} - k.n * k.n.z), side = cross(k.n, run);
		float lo2 = 1e9f, hi2 = -1e9f;
		for (const Poly* p : k.polys)
			for (const Vertex& v : p->v) { lo2 = std::min(lo2, dot(v.p, side)); hi2 = std::max(hi2, dot(v.p, side)); }
		const bool level = k.s->role != Role::Wall;
		const float apart = level ? 0.5f : 0.41f, deep = level ? 0.2f : std::min(0.14f, k.s->thickness - 0.03f);
		int most = 12;
		for (float u = (std::floor(lo2 / apart) + 0.5f) * apart; u < hi2 && most-- > 0; u += apart)
		{
			float from = 1e9f, till = -1e9f;
			bool held = false, holds = false; // whether there is still something to be nailed to at either end
			for (const Poly* p : k.polys)
				for (size_t e = 0; e < p->v.size(); e++)
				{
					const V3 &a = p->v[e].p, &b = p->v[(e + 1) % p->v.size()].p;
					const float ua = dot(a, side) - u, ub = dot(b, side) - u;
					if ((ua < 0) == (ub < 0)) continue;
					const float w = dot(a + (b - a) * (ua / (ua - ub)), run);
					if (w < from - 0.01f || (w < from + 0.01f && p->tag[e] == Rest)) { held = p->tag[e] == Rest; from = std::min(from, w); }
					if (w > till + 0.01f || (w > till - 0.01f && p->tag[e] == Rest)) { holds = p->tag[e] == Rest; till = std::max(till, w); }
				}
			const float gap = till - from;
			if (gap < 0.2f || (!held && !holds)) continue;
			const float old = d.in(0.6f, 0.95f);
			const Tint tint{{old, old * 0.9f, old * 0.74f}};
			const auto beam = [&](float foot, float length2, float way, float droop) {
				const V3 along = unit(run * way - k.n * droop);
				const V3 root = side * u + run * foot + k.n * (k.at - Boards - deep / 2);
				Frame f;
				f.at = root + along * (length2 / 2);
				f.x = along;
				f.y = unit(cross(side, along));
				f.z = cross(f.x, f.y);
				bits.board(f, {length2 / 2, deep / 2, 0.024f}, std::min(0.45f, length2 * 0.3f), tint);
			};
			constexpr float Under = 0.3f; // it goes on behind the edge
			if (held && holds && gap < 3.2f && d.in(0, 1) < 0.38f) { beam(from - Under, gap + 2 * Under, 1, 0); continue; }
			// Snapped. What is left at one end is long, at the other short.
			const float share = d.in(0.1f, 0.8f);
			if (held) beam(from - Under, Under + std::min(1.5f, gap * share * d.in(0.5f, 1.0f)) + 0.08f, 1, d.in(0, 1) < 0.4f ? d.in(0.05f, 0.5f) : 0);
			if (holds) beam(till + Under, Under + std::min(1.5f, gap * (1 - share) * d.in(0.5f, 1.0f)) + 0.08f, -1, d.in(0, 1) < 0.4f ? d.in(0.05f, 0.5f) : 0);
		}
	}
	if (made.empty()) return;
	// They go with the block that is drawn again anyway.
	Block* mine = nullptr;
	float near = 1e9f;
	const V3 at = made[0].a.p;
	for (Block& b : pieces)
	{
		if (b.heap || b.soup.empty() || !b.dirty) continue;
		const float far = length(V3{std::clamp(at.x, b.lo.x, b.hi.x), std::clamp(at.y, b.lo.y, b.hi.y), std::clamp(at.z, b.lo.z, b.hi.z)} - at);
		if (far < near) { near = far; mine = &b; }
	}
	if (!mine) return;
	mine->soup.insert(mine->soup.end(), made.begin(), made.end());
	mine->solid = true;
}

// What came down through a hole lies on the floor below it, and before the wall. It stays there.
void Building::spill(V3 middle, float wide, float amount, bool inside, uint32_t seed)
{
	size_t have = 0;
	Block* mine = nullptr;
	for (Block& b : pieces)
		if (b.heap) { have += b.soup.size(); if (b.spilt && b.soup.size() < 5000) mine = &b; }
	if (have > 20000) return;
	// What one could stand on near there.
	std::vector<const Tri*> ground;
	for (const Block& b : pieces)
	{
		if (b.soup.empty() || b.spilt || middle.x + wide < b.lo.x || middle.x - wide > b.hi.x || middle.y + wide < b.lo.y || middle.y - wide > b.hi.y || b.lo.z > middle.z) continue;
		for (const Tri& t : b.soup)
		{
			const Role role = parts[t.section].role;
			// Indoors the roof is overhead, even where it slopes down beside the hole.
			if ((thick(role) || role == Role::Grit) && !(inside && role == Role::Roof) && faceNormal(t).z > 0.5f && std::min({t.a.p.z, t.b.p.z, t.c.p.z}) < middle.z) ground.push_back(&t);
		}
	}
	const auto under = [&](float x, float y) {
		float best = land.at(x, y, base);
		for (const Tri* t : ground)
		{
			const std::array<float, 2> a{{t->a.p.x, t->a.p.y}}, b{{t->b.p.x, t->b.p.y}}, c{{t->c.p.x, t->c.p.y}}, q{{x, y}};
			const float all = cross2(a, b, c);
			if (all < 1e-9f) continue;
			const float u = cross2(b, c, q) / all, v = cross2(c, a, q) / all, w = 1 - u - v;
			if (u < 0 || v < 0 || w < 0) continue;
			const float h = t->a.p.z * u + t->b.p.z * v + t->c.p.z * w;
			if (h < middle.z - 0.3f) best = std::max(best, h);
		}
		return best;
	};
	// Too far down it no longer belongs to the hole. Where the floor is torn as well, things lie a storey lower.
	const auto far = [&](float h) { return middle.z - h > 12; };
	Dice dice(uint64_t(seed) * 2903 + 41);
	Soup made;
	Debris bits{made, debris, dice};
	const uint32_t kind = uint32_t(dice.next());
	const float high = std::min(0.55f, 0.1f + amount * 0.07f);
	const auto mound = [&](float x, float y) {
		const float r = std::hypot(x - middle.x, y - middle.y) / wide, s = std::max(0.0f, 1 - r * (0.8f + 0.6f * noise(x * 1.3f, y * 1.3f, kind)));
		return high * s * (0.35f + 1.3f * rough(x * 1.9f, y * 1.9f, kind + 3));
	};
	constexpr int Grid = 9;
	std::array<Vertex, (Grid + 1) * (Grid + 1)> net;
	std::array<float, (Grid + 1) * (Grid + 1)> on;
	for (int j = 0; j <= Grid; j++)
		for (int i = 0; i <= Grid; i++)
		{
			const float x = middle.x + wide * (2 * (float(i) + dice.in(-0.3f, 0.3f)) / Grid - 1), y = middle.y + wide * (2 * (float(j) + dice.in(-0.3f, 0.3f)) / Grid - 1);
			const float below = under(x, y), dirt = dice.in(0.45f, 0.85f);
			Vertex& v = net[size_t(j * (Grid + 1) + i)];
			on[size_t(j * (Grid + 1) + i)] = below;
			v.p = {x, y, below + mound(x, y) - 0.02f};
			v.n = {0, 0, 1};
			v.u = x;
			v.v = y;
			v.c = {{dirt, dirt * 0.97f, dirt * 0.92f, alphaOf(Stuff::Fines)}};
		}
	for (int j = 0; j < Grid; j++)
		for (int i = 0; i < Grid; i++)
		{
			const size_t a = size_t(j * (Grid + 1) + i), b = a + 1, c = b + Grid + 1, d = a + Grid + 1;
			const auto [low, top] = std::minmax({on[a], on[b], on[c], on[d]});
			if (top - low > 0.5f || far(low) || mound(net[a].p.x, net[a].p.y) + mound(net[c].p.x, net[c].p.y) < 0.03f) continue;
			for (const auto& k : {std::array<size_t, 3>{a, b, c}, std::array<size_t, 3>{a, c, d}})
			{
				Tri t{net[k[0]], net[k[1]], net[k[2]], grit};
				const V3 n = faceNormal(t);
				for (Vertex* v : {&t.a, &t.b, &t.c}) v->n = unit(v->n + n);
				made.push_back(t);
			}
		}
	const int count = std::clamp(int(amount * 11), 10, 46);
	for (int i = 0; i < count; i++)
	{
		const float turn = dice.in(0, 6.283f), r = wide * std::sqrt(dice.in(0, 1)) * 0.95f, x = middle.x + std::cos(turn) * r, y = middle.y + std::sin(turn) * r, h = under(x, y);
		if (far(h)) continue;
		const float yaw = dice.in(0, 6.283f), what = dice.in(0, 1);
		const V3 at{x, y, h + mound(x, y) + 0.03f}, lie = unit(V3{dice.in(-0.35f, 0.35f), dice.in(-0.35f, 0.35f), 1}), way{std::cos(yaw), std::sin(yaw), dice.in(-0.05f, 0.35f)};
		if (what < (masonry ? 0.25f : 0.5f)) bits.lumber(lying(at + V3{0, 0, 0.05f}, way, lie, dice.in(-0.5f, 0.5f)), dice.in(0.3f, 1.9f));
		else if (what < 0.72f) bits.sheet(lying(at, way, lie, 0), dice.in(0.15f, 0.55f), 0.016f, Stuff::Plaster, {{0.9f, 0.89f, 0.85f}}, {{0.62f, 0.56f, 0.47f}});
		else if (what < 0.8f) bits.sheet(lying(at, way, lie, 0), dice.in(0.2f, 0.5f), 0.1f, Stuff::Plain, {{0.66f, 0.53f, 0.33f}}, {{0.6f, 0.5f, 0.36f}});
		else if (masonry) bits.brick(lying(at, way, lie, dice.in(-0.5f, 0.5f)), wallTint);
		else bits.lump(lying(at, way, lie, dice.in(-0.5f, 0.5f)), {dice.in(0.05f, 0.18f), dice.in(0.04f, 0.14f), dice.in(0.03f, 0.1f)}, Stuff::Stone, {{0.62f, 0.6f, 0.56f}});
	}
	for (int i = 0; i < count * 3; i++)
	{
		const float turn = dice.in(0, 6.283f), r = wide * std::sqrt(dice.in(0, 1)) * 1.3f, x = middle.x + std::cos(turn) * r, y = middle.y + std::sin(turn) * r, h = under(x, y), light = dice.in(0.5f, 1);
		if (far(h)) continue;
		bits.chip(lying({x, y, h + mound(x, y) + 0.015f}, {std::cos(turn * 7), std::sin(turn * 7), 0}, {0, 0, 1}, 0), dice.in(0.04f, 0.16f), dice.in(0, 1) < 0.5f ? Stuff::Wood : Stuff::Plaster, {{light, light * 0.95f, light * 0.86f}});
	}
	if (made.empty()) return;
	if (!mine)
	{
		pieces.emplace_back();
		mine = &pieces.back();
		mine->heap = mine->spilt = true;
	}
	mine->soup.insert(mine->soup.end(), made.begin(), made.end());
	mine->dirty = mine->solid = true;
}

// The rafters, joists and studs behind the boards, every 41 centimetres, broken off beyond the edge of the piece.
void Building::studs(const Raw& raw, bool plastered, Dice& d, Soup& to) const
{
	struct Plane { V3 n; float at; const Section* s; std::vector<const Poly*> polys; };
	std::vector<Plane> planes;
	for (const Poly& p : raw.polys)
	{
		const Section& s = parts[p.section];
		if (!thick(s.role) || s.density > 1000 || s.thickness <= 0.07f || (s.role == Role::Wall && plastered)) continue;
		const float at = dot(p.v[0].p, p.n);
		Plane* mine = nullptr;
		for (Plane& k : planes)
			if (dot(k.n, p.n) > 0.995f && std::fabs(k.at - at) < 0.04f) mine = &k;
		if (!mine)
		{
			if (planes.size() >= 6) continue;
			planes.push_back({p.n, at, &s, {}});
			mine = &planes.back();
		}
		mine->polys.push_back(&p);
	}
	Debris bits{to, debris, d};
	for (const Plane& k : planes)
	{
		// They run up the wall and up the slope of the roof.
		const V3 run = unit(V3{0, 0, 1} - k.n * k.n.z, unit(cross(k.n, V3{0, 1, 0}), {1, 0, 0})), side = cross(k.n, run);
		float lo2 = 1e9f, hi2 = -1e9f;
		for (const Poly* p : k.polys)
			for (const Vertex& v : p->v) { lo2 = std::min(lo2, dot(v.p, side)); hi2 = std::max(hi2, dot(v.p, side)); }
		const float deep = std::min(0.19f, k.s->thickness - 0.03f);
		int most = 14;
		for (float u = (std::floor(lo2 / 0.41f) + 0.5f) * 0.41f; u < hi2 && most-- > 0; u += 0.41f)
		{
			float from = 1e9f, till = -1e9f;
			for (const Poly* p : k.polys)
				for (size_t e = 0; e < p->v.size(); e++)
				{
					const V3 &a = p->v[e].p, &b = p->v[(e + 1) % p->v.size()].p;
					const float ua = dot(a, side) - u, ub = dot(b, side) - u;
					if ((ua < 0) == (ub < 0)) continue;
					const float w = dot(a + (b - a) * (ua / (ua - ub)), run);
					from = std::min(from, w);
					till = std::max(till, w);
				}
			if (till - from < 0.25f || d.in(0, 1) < 0.08f) continue;
			from -= d.in(-0.1f, 0.28f);
			till += d.in(-0.1f, 0.28f);
			const float old = d.in(0.5f, 0.85f);
			Frame f;
			f.at = side * u + run * ((from + till) / 2) + k.n * (k.at - 0.03f - deep / 2);
			f.x = run;
			f.y = k.n;
			f.z = cross(f.x, f.y);
			bits.board(f, {(till - from) / 2, deep / 2, 0.02f}, 0.18f, {{old, old * 0.95f, old * 0.87f}});
		}
	}
}

// Turns the flat pieces of each chunk into something with a back and sides.
std::vector<Chunk> Building::finish(std::vector<Raw>& raws, bool fell) const
{
	std::vector<Chunk> made;
	for (const Raw& raw : raws)
	{
		std::map<std::pair<Key3, Key3>, int> edges;
		auto edgeKey = [](const Poly& p, size_t e) {
			Key3 a = weld(p.v[e].p, 0.005f), b = weld(p.v[(e + 1) % p.v.size()].p, 0.005f);
			if (b < a) std::swap(a, b);
			return std::make_pair(a, b);
		};
		for (const Poly& p : raw.polys)
			if (thick(parts[p.section].role))
				for (size_t e = 0; e < p.v.size(); e++) edges[edgeKey(p, e)]++;
		Chunk c;
		c.fell = fell;
		Dice own2(uint32_t(raw.polys.empty() ? 1 : int(raw.polys[0].v[0].p.x * 731) ^ int(raw.polys[0].v[0].p.y * 1973) ^ int(raw.polys[0].v[0].p.z * 397)));
		const bool plastered = own2.in(0, 1) < 0.5f;
		for (const Poly& p : raw.polys)
		{
			const Section& s = parts[p.section];
			if (s.role == Role::Detail) { emit(p, c.mesh); continue; }
			if (!thick(s.role)) continue;
			emit(p, c.mesh);
			// Timber: boards on a frame, not a solid slab. Half of the walls keep their plaster.
			const bool frame = framed(s) && (s.role != Role::Wall || !plastered);
			const V3 d = p.n * -(frame ? Boards : s.thickness);
			Poly back = p;
			std::reverse(back.v.begin(), back.v.end());
			const bool wall = s.role == Role::Wall && !frame;
			for (Vertex& v : back.v)
			{
				v.p = v.p + d;
				v.n = p.n * -1;
				v.c = wall ? std::array<float, 4>{{0.8f, 0.78f, 0.73f, alphaOf(Stuff::Plaster)}} : std::array<float, 4>{{0.62f, 0.58f, 0.52f, alphaOf(s.density > 1000 ? Stuff::Stone : Stuff::Wood)}};
				// Its own flat picture, in metres.
				const V3 along = unit(cross(std::fabs(p.n.z) < 0.9f ? V3{0, 0, 1} : V3{0, 1, 0}, p.n));
				v.u = dot(v.p, along);
				v.v = dot(v.p, cross(p.n, along));
			}
			back.section = rim;
			emit(back, c.mesh);
			for (size_t e = 0; e < p.v.size(); e++)
			{
				if (edges[edgeKey(p, e)] > 1) continue;
				const V3 a = p.v[e].p, b = p.v[(e + 1) % p.v.size()].p;
				const size_t was = c.mesh.size();
				quad(a, b, b + d, a + d, cross(b - a, p.n), rim, c.mesh);
				paint(c.mesh, was, s.density > 1000 ? Stuff::Stone : Stuff::Wood, broken(s));
				if (p.tag[e] >= 0 || p.tag[e] == Rest) teeth(p, e, unit(cross(b - a, p.n)), fell ? 0.55f : 0.16f, own2, c.mesh);
			}
			c.mass += areaOf(p) * s.thickness * s.density;
		}
		if (c.mesh.empty() || c.mass < 0.5f) continue;
		studs(raw, plastered, own2, c.mesh);
		// Its largest face decides how the box lies, so that a slab gets a flat box.
		V3 facing;
		float widest = 0;
		for (const Poly& p : raw.polys)
		{
			const float w = thick(parts[p.section].role) ? areaOf(p) : 0;
			if (w > widest) { widest = w; facing = p.n; }
		}
		c.axis[0] = unit(facing);
		c.axis[1] = unit(cross(std::fabs(facing.z) < 0.9f ? V3{0, 0, 1} : V3{1, 0, 0}, c.axis[0]));
		c.axis[2] = cross(c.axis[0], c.axis[1]);
		auto own = [&](V3 p) { return V3{dot(p, c.axis[0]), dot(p, c.axis[1]), dot(p, c.axis[2])}; };
		const V3 near = c.mesh[0].a.p;
		for (Tri& t : c.mesh)
			for (Vertex* v : {&t.a, &t.b, &t.c}) { v->p = own(v->p - near); v->n = own(v->n); }
		V3 a, b;
		bounds(c.mesh, a, b);
		const V3 m = (a + b) * 0.5f;
		c.half = (b - a) * 0.5f;
		c.centre = near + c.axis[0] * m.x + c.axis[1] * m.y + c.axis[2] * m.z;
		for (Tri& t : c.mesh)
			for (Vertex* v : {&t.a, &t.b, &t.c}) v->p = v->p - m;
		made.push_back(std::move(c));
	}
	return made;
}

// Panes near the blast go whole.
void Building::shatter(V3 at, float reach, Result& out)
{
	for (Block& b : pieces)
	{
		if (b.soup.empty()) continue;
		if (length(V3{std::clamp(at.x, b.lo.x, b.hi.x), std::clamp(at.y, b.lo.y, b.hi.y), std::clamp(at.z, b.lo.z, b.hi.z)} - at) > reach) continue;
		const size_t was = b.soup.size();
		b.soup.erase(std::remove_if(b.soup.begin(), b.soup.end(), [&](const Tri& t) {
			if (parts[t.section].role != Role::Glass) return false;
			const V3 m = (t.a.p + t.b.p + t.c.p) * (1 / 3.0f);
			// Both halves of a pane, or a slanting half would stay in its frame.
			if (std::min({length(t.a.p - at), length(t.b.p - at), length(t.c.p - at)}) > reach) return false;
			out.shards.push_back({m, faceNormal(t), areaOf(t)});
			return true;
		}), b.soup.end());
		b.dirty |= b.soup.size() != was;
	}
}

Result Building::strike(const Hit& hit)
{
	Result out;
	if (pieces.empty()) return out;
	if (hit.glassOnly) { shatter(hit.at, hit.radius, out); return out; }
	struck++;
	const float r = std::clamp(hit.radius, 0.3f, 8.0f);
	const V3 n = unit(hit.normal);
	const V3 side = unit(cross(std::fabs(n.z) < 0.9f ? V3{0, 0, 1} : V3{1, 0, 0}, n));
	const V3 up = cross(n, side);
	Dice dice(uint64_t(hit.seed) * 7919 + 17);
	Sites s;
	const int count = std::clamp(int(7 + r * 4), 9, 18);
	const float turn = dice.in(0, 6.283f);
	// No two holes alike: some are long, some bite far out on one side.
	const float longer = dice.in(0.8f, 1.35f), leans = dice.in(0, 3.1416f);
	const V3 long_ = side * std::cos(leans) + up * std::sin(leans), short_ = cross(n, long_);
	auto put = [&](float angle, float far, float deep) {
		const V3 off = side * (std::cos(angle) * far) + up * (std::sin(angle) * far);
		s.at.push_back(hit.at + long_ * (dot(off, long_) * longer) + short_ * (dot(off, short_) / longer) + n * deep);
	};
	put(0, 0, 0);
	for (int i = 0; i < count; i++)
	{
		// The golden angle spreads them evenly; the dice keep it from looking even.
		const float f = std::sqrt((float(i) + 0.7f) / float(count));
		put(turn + float(i) * 2.39996f + dice.in(-0.4f, 0.4f), r * f * dice.in(0.75f, 1.0f), r * dice.in(-0.2f, 0.2f));
	}
	s.inner = int(s.at.size());
	for (int i = 0; i < 11; i++) put(turn + (float(i) + dice.in(-0.3f, 0.3f)) * 0.5712f, r * dice.in(1.25f, 2.0f), r * dice.in(-0.25f, 0.25f));
	put(0, 0, r * 2.4f);
	put(0, 0, r * -2.4f);
	fracture(s, hit.at, r * 3.1f, out, false);
	float lost = 0;
	for (const Chunk& c : out.chunks) lost += 4 * c.half.y * c.half.z;
	lost *= 0.6f;

	shatter(hit.at, r * 2.5f, out);
	refresh();
	if (!giveWay(out, hit.seed))
	{
		dropLoose(out, hit.seed);
		if (lost > 0.5f)
		{
			const float wide = std::clamp(r * 1.3f, 0.9f, 2.6f);
			if (std::fabs(n.z) > 0.35f) spill(hit.at - n * 0.3f, wide, lost, true, hit.seed);
			else
			{
				spill(hit.at - n * (wide * 0.9f), wide, lost * 0.6f, true, hit.seed);
				spill(hit.at + n * (wide * 0.8f), wide, lost * 0.6f, false, hit.seed + 1);
			}
		}
	}
	return out;
}

// The lowest storey with too little wall left drops all that is above it.
bool Building::giveWay(Result& out, uint32_t seed)
{
	int weak = -1;
	const float wide = std::max(1.0f, (hi.x - lo.x) / 2), deep = std::max(1.0f, (hi.y - lo.y) / 2);
	for (size_t i = 0; i < whole.size() && weak < 0; i++)
	{
		if (whole[i][0] < 1 || left[i][0] < 0.01f) continue;
		const float share = left[i][0] / whole[i][0];
		// Which way what is left leans, as a share of the building's own size.
		const float dx = (left[i][1] / left[i][0] - whole[i][1] / whole[i][0]) / wide, dy = (left[i][2] / left[i][0] - whole[i][2] / whole[i][0]) / deep;
		if (share < (loaded ? 0.65f : 0.45f) || (share < (loaded ? 0.85f : 0.75f) && dx * dx + dy * dy > (loaded ? 0.14f * 0.14f : 0.2f * 0.2f))) weak = int(i);
	}
	const bool spent = struck >= MaxStrikes || triangles() > limit;
	if (weak < 0 && !spent) return false;
	if (weak < 0)
	{
		// Tired out: it breaks where it has lost most. Too much to draw: all of it comes down.
		weak = 0;
		float least = 1;
		for (size_t i = 0; i < whole.size() && triangles() <= limit; i++)
			if (whole[i][0] >= 1 && left[i][0] >= 0.01f && left[i][0] / whole[i][0] < least - 0.001f) { least = left[i][0] / whole[i][0]; weak = int(i); }
	}
	const float z = base + (float(weak) + 0.3f) * storey;
	const uint32_t shape = uint32_t(seed) * 31 + 7;
	const V3 size = hi - lo;
	const float tall = std::max(1.0f, hi.z - z);
	// About forty pieces of a house, seventy of a tower.
	const float space = std::max(1.0f, size.x * size.y * tall);
	const float step = std::max(1.8f, std::cbrt(space / std::min(70.0f, 40 + space / 400)));
	const size_t first = out.chunks.size();
	Dice dice(uint64_t(seed) * 104729 + 5);
	Sites s;
	std::vector<V3> below;
	const int nx = std::max(1, int(std::ceil(size.x / step))), ny = std::max(1, int(std::ceil(size.y / step))), nz = std::max(1, int(std::ceil(tall / step)));
	for (int k = 0; k < nz; k++)
		for (int j = 0; j < ny; j++)
			for (int i = 0; i < nx; i++)
			{
				const V3 p{lo.x + size.x * (float(i) + dice.in(0.1f, 0.9f)) / float(nx), lo.y + size.y * (float(j) + dice.in(0.1f, 0.9f)) / float(ny),
					z + tall * (float(k) + dice.in(0.15f, 0.85f)) / float(nz)};
				s.at.push_back(p);
				if (k > 0) continue;
				// It breaks off unevenly: here to the floor, there a corner of the wall stands.
				const float stub = std::pow(rough(p.x * 0.23f, p.y * 0.23f, shape), 2.0f) * 2.6f * storey - 0.35f * storey;
				below.push_back({p.x, p.y, 2 * (z + std::clamp(stub, -0.22f * storey, 0.42f * storey)) - p.z});
			}
	s.inner = int(s.at.size());
	s.at.insert(s.at.end(), below.begin(), below.end());
	for (Block& b : pieces)
		if (b.heap && !b.soup.empty()) { b.soup.clear(); b.dirty = b.solid = true; }
	fracture(s, (lo + hi) * 0.5f, length(size) * 2 + 10, out, true);
	// No scrap of the roof stays up on a stub.
	const float highest = z + 0.62f * storey;
	for (Block& b : pieces)
	{
		if (b.heap || b.hi.z < highest) continue;
		const size_t was = b.soup.size();
		b.soup.erase(std::remove_if(b.soup.begin(), b.soup.end(), [&](const Tri& t) {
			const Role role = parts[t.section].role;
			const float top = std::max({t.a.p.z, t.b.p.z, t.c.p.z});
			return t.a.p.z + t.b.p.z + t.c.p.z > highest * 3 || ((role == Role::Detail || role == Role::Glass) && top > highest);
		}), b.soup.end());
		if (b.soup.size() != was) b.dirty = b.solid = true;
	}
	// Nor does a shred of wall that has lost what held it.
	{
		std::vector<size_t> up;
		std::vector<float> foot;
		std::map<Key3, size_t> at;
		const auto root = [&](size_t i) { while (up[i] != i) i = up[i] = up[up[i]]; return i; };
		for (const Block& b : pieces)
			for (const Tri& t : b.soup)
			{
				const size_t i = up.size();
				up.push_back(i);
				foot.push_back(b.heap ? -1e9f : std::min({t.a.p.z, t.b.p.z, t.c.p.z}));
				if (b.heap) continue;
				for (const Vertex* v : {&t.a, &t.b, &t.c})
				{
					const auto [it, fresh] = at.emplace(weld(v->p, 0.02f), i);
					if (fresh) continue;
					const size_t p = root(i), q = root(it->second);
					foot[q] = std::min(foot[p], foot[q]);
					up[p] = q;
				}
			}
		size_t i = 0;
		for (Block& b : pieces)
		{
			const size_t was = b.soup.size();
			b.soup.erase(std::remove_if(b.soup.begin(), b.soup.end(), [&](const Tri&) { return foot[root(i++)] > z + 0.2f * storey; }), b.soup.end());
			if (b.soup.size() != was) b.dirty = b.solid = true;
		}
	}
	pileUp(out, first, base + float(weak) * storey, tall, weak > 0, seed);
	out.collapsed = true;
	out.fellFrom = z;
	refresh();
	// The stubs of this storey carry nothing, so they can't give way.
	for (size_t i = size_t(weak); i < whole.size(); i++) whole[i] = {{0, 0, 0}};
	loaded = weak <= 2;
	hi.z = std::min(hi.z, z + storey);
	struck = 0;
	dropLoose(out, seed + 1);
	// All that came down on the floor below may be too much for what is left of its walls.
	if (weak > 0 && loaded) giveWay(out, seed + 2);
	return true;
}

// A break is never straight: boards end in splinters, bricks stick out of the row.
void Building::fringe(V3 a, V3 b, V3 deep, V3 out, float density, Dice& dice, Soup& to) const
{
	const V3 edge = b - a;
	const float long_ = length(edge), thick_ = length(deep);
	if (long_ < 0.05f || thick_ < 0.03f) return;
	Debris bits{to, debris, dice};
	const bool stone = density > 1000;
	const V3 face = unit(deep) * -1; // outwards, through the wall
	const V3 level = unit(cross({0, 0, 1}, face), unit(edge)), up = cross(face, level);
	const int count = int(long_ * (stone ? 9.0f : 6.5f) * std::min(1.5f, 0.6f + thick_ * 2) + dice.in(0, 1));
	for (int i = 0; i < count; i++)
	{
		const V3 at = a + edge * dice.in(0, 1) + deep * dice.in(0.1f, 0.9f);
		if (stone)
		{
			// In its course, as the mason laid it.
			Frame f = lying(at + out * dice.in(-0.03f, 0.06f), level, up, 0);
			f.y = face; f.z = up;
			bits.brick(f, wallTint);
			continue;
		}
		// Boards run level, studs upright. The one that points out of the hole is what one sees.
		const bool levelled = std::fabs(dot(out, level)) > std::fabs(dot(out, up)) ? dice.in(0, 1) < 0.85f : dice.in(0, 1) < 0.2f;
		V3 way = levelled ? level : up;
		if (dot(way, out) < 0) way = way * -1;
		way = unit(way + out * dice.in(0, 0.35f) + face * dice.in(-0.25f, 0.25f));
		const float len = dice.in(0.12f, 0.6f) * dice.in(0.5f, 1.2f);
		bits.lumber(lying(at + way * (len * 0.3f), way, face, dice.in(0, 1) < 0.7f ? 0 : 1.5708f), len);
	}
}

// Triangles of a piece that do not touch its largest part: a gutter or a shutter that hung on something else.
static std::vector<bool> strays(const Soup& soup)
{
	std::vector<size_t> up(soup.size());
	for (size_t i = 0; i < up.size(); i++) up[i] = i;
	const auto root = [&](size_t i) { while (up[i] != i) i = up[i] = up[up[i]]; return i; };
	std::map<Key3, size_t> at;
	for (size_t i = 0; i < soup.size(); i++)
		for (const Vertex* v : {&soup[i].a, &soup[i].b, &soup[i].c})
		{
			const auto [it, fresh] = at.emplace(weld(v->p, 0.01f), i);
			if (!fresh) up[root(i)] = root(it->second);
		}
	struct Part { float big = 0; V3 lo{1e9f, 1e9f, 1e9f}, hi{-1e9f, -1e9f, -1e9f}; };
	std::map<size_t, Part> parts;
	size_t main = 0;
	float most = -1;
	for (size_t i = 0; i < soup.size(); i++)
	{
		Part& p = parts[root(i)];
		p.big += areaOf(soup[i]);
		for (const Vertex* v : {&soup[i].a, &soup[i].b, &soup[i].c}) grow(p.lo, p.hi, v->p);
		if (p.big > most) { most = p.big; main = root(i); }
	}
	const Part big = parts[main];
	std::vector<bool> out(soup.size());
	for (size_t i = 0; i < soup.size(); i++)
	{
		const Part& p = parts[root(i)];
		const float gap = 0.12f;
		out[i] = p.lo.x > big.hi.x + gap || p.lo.y > big.hi.y + gap || p.lo.z > big.hi.z + gap || p.hi.x < big.lo.x - gap || p.hi.y < big.lo.y - gap || p.hi.z < big.lo.z - gap;
	}
	return out;
}

// What a collapse leaves behind for good: an uneven mound of all that the building was made of.
void Building::pileUp(const Result& out, size_t first, float ground, float fallen, bool inside, uint32_t seed)
{
	Dice dice(uint64_t(seed) * 6151 + 11);
	V3 a{1e9f, 1e9f, 0}, z{-1e9f, -1e9f, 0};
	for (const auto& p : outline) grow(a, z, {p[0], p[1], 0});
	const float high = std::clamp(fallen * 0.15f, 0.7f, 9.0f), spill = inside ? 0.0f : 1.0f + high * 0.55f;
	const float slope = std::max(1.0f, std::min(std::min(z.x - a.x, z.y - a.y) * 0.4f, high * 2.0f));
	const uint32_t kind = uint32_t(dice.next());
	const bool narrow = inside && tops.any() && tops.narrower(ground);
	const std::vector<float> within = narrow ? tops.depth(ground) : std::vector<float>();
	// How far inside the outline, below zero outside.
	auto depth = [&](float x, float y) {
		float near = 1e9f;
		bool in = false;
		for (size_t i = 0, j = outline.size() - 1; i < outline.size(); j = i++)
		{
			const auto &p = outline[i], &q = outline[j];
			const float ex = q[0] - p[0], ey = q[1] - p[1], wx = x - p[0], wy = y - p[1];
			const float t = std::clamp((wx * ex + wy * ey) / std::max(1e-9f, ex * ex + ey * ey), 0.0f, 1.0f);
			near = std::min(near, std::hypot(wx - ex * t, wy - ey * t));
			if ((p[1] > y) != (q[1] > y) && x < ex * (y - p[1]) / ey + p[0]) in = !in;
		}
		if (in && narrow)
		{
			const float u = (x - tops.ox) * tops.dx + (y - tops.oy) * tops.dy, v = (y - tops.oy) * tops.dx - (x - tops.ox) * tops.dy;
			const float more = within[size_t(std::clamp(int(v / tops.step), 0, tops.ny - 1) * tops.nx + std::clamp(int(u / tops.step), 0, tops.nx - 1))];
			near = more > 0 ? std::min(near, more) : -0.5f; // outside, on the terrace
		}
		return in ? near : -near;
	};
	auto below = [&](float x, float y) { return inside ? ground : land.at(x, y, ground); };
	// Big mounds where walls and floors came together, hollows between, a ragged foot.
	const float wide = 0.9f / std::max(2.5f, high * 1.6f);
	auto height = [&](float x, float y) {
		const float reach = inside ? 0.01f : spill * (0.15f + 1.5f * noise(x * 0.42f, y * 0.42f, kind + 9));
		const float s = std::clamp((depth(x, y) + reach) / (slope + reach), 0.0f, 1.0f);
		if (s <= 0) return 0.0f;
		const float big = rough(x * wide, y * wide, kind), small = rough(x * 0.9f, y * 0.9f, kind + 5);
		const float body = high * s * (2 - s) * (0.25f + 1.2f * big * big * (1.4f - 0.4f * big));
		const float knobs = std::fabs(noise(x * 1.7f, y * 1.7f, kind + 12) - 0.5f);
		return body + (small - 0.35f + knobs * 0.5f) * std::min(1.0f, s * 4) * std::min(0.95f, 0.4f + high * 0.12f);
	};
	auto slopeAt = [&](float x, float y) {
		const float e = 0.35f;
		return unit({height(x - e, y) - height(x + e, y), height(x, y - e) - height(x, y + e), 2 * e});
	};

	Block heap;
	heap.heap = true;
	const float grid = std::max(0.36f, std::max(z.x - a.x, z.y - a.y) / 52), over = spill * 1.7f;
	const int nx = int((z.x - a.x + 2 * over) / grid) + 2, ny = int((z.y - a.y + 2 * over) / grid) + 2;
	std::vector<Vertex> mesh(size_t(nx * ny));
	std::vector<uint8_t> there(mesh.size());
	for (int j = 0; j < ny; j++)
		for (int i = 0; i < nx; i++)
		{
			Vertex& v = mesh[size_t(j * nx + i)];
			const float x = a.x - over + (float(i) + dice.in(-0.35f, 0.35f)) * grid, y = a.y - over + (float(j) + dice.in(-0.35f, 0.35f)) * grid;
			const float h = height(x, y);
			there[size_t(j * nx + i)] = h > 0;
			// The edge goes a little into the ground, so that no gap shows on a slope.
			v.p = {x, y, below(x, y) + (h > 0 ? h + dice.in(-0.1f, 0.1f) * std::min(1.0f, h) : inside ? 0.02f : -0.35f)};
			v.u = x;
			v.v = y;
			// Dust here, soot and earth there.
			const float dirt = 0.42f + 0.5f * rough(x * 0.5f, y * 0.5f, kind + 21);
			v.c = {{dirt, dirt * 0.99f, dirt * 0.99f, alphaOf(Stuff::Fines)}};
			v.n = {0, 0, 0};
		}
	std::vector<std::array<size_t, 3>> faces;
	for (int j = 0; j + 1 < ny; j++)
		for (int i = 0; i + 1 < nx; i++)
		{
			const size_t k[4] = {size_t(j * nx + i), size_t(j * nx + i + 1), size_t((j + 1) * nx + i + 1), size_t((j + 1) * nx + i)};
			for (const auto& c : {std::array<size_t, 3>{k[0], k[1], k[2]}, std::array<size_t, 3>{k[0], k[2], k[3]}})
			{
				if (inside ? !(there[c[0]] && there[c[1]] && there[c[2]]) : !(there[c[0]] || there[c[1]] || there[c[2]])) continue;
				faces.push_back(c);
				const V3 n = cross(mesh[c[1]].p - mesh[c[0]].p, mesh[c[2]].p - mesh[c[0]].p);
				for (const size_t q : c) mesh[q].n = mesh[q].n + n;
			}
		}
	for (Vertex& v : mesh) v.n = unit(v.n);
	for (const auto& c : faces) heap.soup.push_back({mesh[c[0]], mesh[c[1]], mesh[c[2]], grit});

	// The big pieces lie about where they stood: walls have gone over outwards, the roof is on top.
	std::vector<size_t> order;
	for (size_t i = first; i < out.chunks.size(); i++) order.push_back(i);
	for (size_t i = order.size(); i > 1; i--) std::swap(order[i - 1], order[size_t(dice.next() % i)]);
	size_t room = 14000;
	for (const size_t i : order)
	{
		const Chunk& c = out.chunks[i];
		if (c.mesh.size() > std::min<size_t>(room, 1800)) continue;
		const float tilt = std::fabs(c.axis[0].z);
		const V3 outwards = unit({c.centre.x - (a.x + z.x) / 2, c.centre.y - (a.y + z.y) / 2, 0}, {1, 0, 0});
		V3 at;
		bool found = false;
		for (int tries = 0; tries < 14 && !found; tries++)
		{
			const float loose = 0.6f + 0.25f * float(tries);
			at = c.centre + outwards * (tilt < 0.4f ? dice.in(-1.5f, 1.4f) : dice.in(-1, 0.5f)) + V3{dice.in(-loose, loose), dice.in(-loose, loose), 0};
			found = depth(at.x, at.y) > (inside ? std::max(c.half.y, c.half.z) : -spill * 0.8f);
		}
		if (!found) continue;
		// It leans on what is under it, at any angle; some stand up on end.
		const V3 lie = slopeAt(at.x, at.y);
		const float steep = dice.in(0, 1), lean = steep < 0.16f && std::max(c.half.y, c.half.z) < 2.2f ? dice.in(0.8f, 1.35f) : dice.in(0.05f, 0.5f), yaw = dice.in(0, 6.283f), side = dice.in(0, 1) < (tilt > 0.4f ? 0.12f : 0.4f) ? -1.0f : 1.0f;
		const V3 any = unit(cross(lie, V3{std::cos(yaw), std::sin(yaw), 0.1f}));
		const V3 x = unit(lie * std::cos(lean) + any * std::sin(lean)) * side;
		V3 y = unit(cross(std::fabs(x.z) < 0.95f ? V3{0, 0, 1} : V3{std::cos(yaw), std::sin(yaw), 0}, x));
		V3 w = cross(x, y);
		const float spin = dice.in(-0.6f, 0.6f);
		const V3 y2 = y * std::cos(spin) + w * std::sin(spin);
		w = cross(x, y2);
		y = y2;
		const float sunk = std::sin(lean) * std::min(c.half.y, c.half.z);
		at.z = below(at.x, at.y) + height(at.x, at.y) + std::min(c.half.x, 0.4f) * 0.4f + sunk * dice.in(0.05f, 0.45f);
		room -= c.mesh.size();
		const std::vector<bool> stray = strays(c.mesh);
		for (size_t k = 0; k < c.mesh.size(); k++)
		{
			if (stray[k]) continue;
			Tri t = c.mesh[k];
			for (Vertex* v : {&t.a, &t.b, &t.c})
			{
				v->p = at + x * v->p.x + y * v->p.y + w * v->p.z;
				v->n = x * v->n.x + y * v->n.y + w * v->n.z;
				// Nothing hangs through the floor below or into thin air under the ground.
				v->p.z = std::max(v->p.z, inside ? ground : below(v->p.x, v->p.y) - 0.6f);
			}
			if (areaOf(t) > 1e-6f) heap.soup.push_back(t);
		}
	}

	// And everything else a house is made of. This is what tells the eye how big it all is.
	Debris bits{heap.soup, debris, dice};
	const float ground2 = (z.x - a.x) * (z.y - a.y);
	const auto scrap = [&](V3 at, V3 lie, bool loose) {
		const float yaw = dice.in(0, 6.283f), pick = dice.in(0, 1);
		const V3 flat{std::cos(yaw), std::sin(yaw), 0};
		V3 way = unit(flat - lie * dot(flat, lie));
		if (!loose) way = unit(way + lie * (dice.in(0, 1) < 0.2f ? dice.in(0.3f, 1.3f) : dice.in(-0.12f, 0.3f)));
		// A tower is concrete, in lumps as big as a car.
		const bool tower = high > 2.2f;
		const float huge = tower && !loose ? std::min(5.0f, high * 0.7f) * dice.in(0.35f, 1.3f) : 1.0f;
		const float wood = tower ? 0.1f : masonry ? 0.42f : 0.52f, brick = tower ? 0.16f : masonry ? 0.58f : 0.56f, lumps = tower ? 0.78f : masonry ? 0.7f : 0.68f, plaster = 0.85f, shingle = masonry ? 0.92f : 0.95f;
		if (pick < wood)
		{
			const float len = dice.in(0, 1) < 0.35f ? dice.in(1.2f, 3.0f) : dice.in(0.25f, 1.3f);
			bits.lumber(lying(at + lie * 0.03f + way * (loose ? 0 : len * 0.15f), way, lie, loose ? 0 : dice.in(-0.7f, 0.7f)), len);
		}
		else if (pick < brick)
		{
			// Never one alone.
			for (int k = 0, n = 2 + int(dice.next() % 5); k < n; k++)
			{
				const V3 by{dice.in(-0.4f, 0.4f), dice.in(-0.4f, 0.4f), 0};
				const V3 on{at.x + by.x, at.y + by.y, below(at.x + by.x, at.y + by.y) + (loose ? 0.0f : std::max(0.0f, height(at.x + by.x, at.y + by.y))) + 0.025f};
				bits.brick(lying(on, V3{dice.in(-1, 1), dice.in(-1, 1), dice.in(-0.5f, 0.5f)}, lie, dice.in(-0.5f, 0.5f)), masonry ? wallTint : Tint{{0.55f, 0.52f, 0.48f}});
			}
		}
		else if (pick < lumps) bits.lump(lying(at, way, lie, dice.in(-0.6f, 0.6f)), V3{dice.in(0.06f, 0.3f), dice.in(0.05f, 0.22f), dice.in(0.04f, 0.15f)} * huge, Stuff::Stone, {{0.62f, 0.6f, 0.56f}});
		else if (pick < plaster) bits.sheet(lying(at + lie * 0.04f, way, lie, dice.in(-0.4f, 0.4f)), dice.in(0.12f, 0.75f), 0.013f, Stuff::Plaster, {{0.86f, 0.85f, 0.82f}}, {{0.6f, 0.55f, 0.47f}});
		else if (pick < shingle) bits.sheet(lying(at + lie * 0.03f, way, lie, dice.in(-0.4f, 0.4f)), dice.in(0.12f, 0.5f), 0.012f, Stuff::Fines, {{0.3f, 0.29f, 0.29f}}, {{0.12f, 0.12f, 0.12f}});
		else if (pick < 0.99f) bits.sheet(lying(at + lie * 0.05f, way, lie, dice.in(-0.6f, 0.6f)), dice.in(0.3f, 0.9f), 0.015f, Stuff::Wood, {{0.8f, 0.74f, 0.62f}}, {{0.7f, 0.62f, 0.5f}});
		else bits.sheet(lying(at + lie * 0.08f, way, lie, dice.in(-0.5f, 0.5f)), dice.in(0.25f, 0.6f), 0.09f, Stuff::Plain, {{0.72f, 0.52f, 0.5f}}, {{0.68f, 0.62f, 0.52f}});
	};
	const size_t most = heap.soup.size() + size_t(std::clamp(ground2 * 110.0f, 44000.0f, 95000.0f)), clean = heap.soup.size();
	// Chips and crumbs everywhere, thinning out towards the lawn.
	for (int i = 0, n = std::clamp(int(ground2 * 20.0f), 700, 9000); i < n; i++)
	{
		const float x = dice.in(a.x - spill * 1.5f, z.x + spill * 1.5f), y = dice.in(a.y - spill * 1.5f, z.y + spill * 1.5f), h = height(x, y);
		if (h <= 0 && (inside || dice.in(0, 1) > std::exp((depth(x, y) + spill * 0.6f) * 0.7f))) continue;
		const float yaw = dice.in(0, 6.283f), what = dice.in(0, 1), light = dice.in(0.45f, 1.0f);
		const V3 lie = h > 0 ? unit(slopeAt(x, y) + V3{dice.in(-0.7f, 0.7f), dice.in(-0.7f, 0.7f), 0}) : V3{0, 0, 1};
		const Frame f = lying({x, y, below(x, y) + std::max(0.0f, h) + 0.02f}, V3{std::cos(yaw), std::sin(yaw), 0}, lie, 0);
		const float size = 0.03f + 0.16f * dice.in(0, 1) * dice.in(0, 1);
		if (what < 0.3f) bits.chip(f, size * 1.4f, Stuff::Wood, {{light, light * 0.95f, light * 0.85f}});
		else if (what < 0.55f) bits.chip(f, size, Stuff::Plaster, {{0.55f + 0.4f * light, 0.54f + 0.4f * light, 0.5f + 0.4f * light}});
		else if (what < 0.8f) bits.chip(f, size, Stuff::Stone, masonry ? Tint{{wallTint[0] * light, wallTint[1] * light, wallTint[2] * light}} : Tint{{light * 0.7f, light * 0.68f, light * 0.64f}});
		else bits.chip(f, size * 1.3f, Stuff::Fines, {{0.3f * light, 0.3f * light, 0.3f * light}});
	}
	for (int i = 0, n = std::clamp(int(ground2 * 9.0f), 300, 5200), tries = n * 3; i < n && tries > 0 && heap.soup.size() < most; tries--)
	{
		const float x = dice.in(a.x - spill, z.x + spill), y = dice.in(a.y - spill, z.y + spill), h = height(x, y);
		if (h <= 0.04f) continue;
		i++;
		scrap({x, y, below(x, y) + h}, slopeAt(x, y), false);
	}
	// Some of it flew across the lawn.
	if (!inside)
		for (int i = 0, n = std::clamp(int(ground2 * 1.1f), 60, 260); i < n; i++)
		{
			const size_t e = size_t(dice.next() % outline.size());
			const auto &p = outline[e], &q = outline[(e + 1) % outline.size()];
			const float along = dice.in(0, 1), far = spill * 0.5f - std::log(std::max(0.02f, dice.in(0, 1))) * (1.6f + high * 0.6f);
			V3 n2 = unit({q[1] - p[1], p[0] - q[0], 0});
			const V3 mid{p[0] + (q[0] - p[0]) * along, p[1] + (q[1] - p[1]) * along, 0};
			if (depth(mid.x + n2.x * 0.1f, mid.y + n2.y * 0.1f) > 0) n2 = n2 * -1;
			const V3 at = mid + n2 * far + V3{dice.in(-1, 1), dice.in(-1, 1), 0};
			if (depth(at.x, at.y) > 0) continue;
			const float e2 = 0.5f;
			scrap({at.x, at.y, below(at.x, at.y) + std::max(0.0f, height(at.x, at.y))},
				unit({below(at.x - e2, at.y) - below(at.x + e2, at.y), below(at.x, at.y - e2) - below(at.x, at.y + e2), 2 * e2}), true);
		}
	// Plaster dust lies on all of it, thickest low down.
	for (size_t i = clean; i < heap.soup.size(); i++)
	{
		Tri& t = heap.soup[i];
		const float dust = std::clamp(0.25f + 0.35f * rough(t.a.p.x * 0.7f, t.a.p.y * 0.7f, kind + 40) + 0.25f * faceNormal(t).z, 0.1f, 0.7f);
		for (Vertex* v : {&t.a, &t.b, &t.c})
			for (size_t k = 0; k < 3; k++) v->c[k] += (std::array<float, 3>{{0.6f, 0.57f, 0.52f}}[k] - v->c[k]) * dust;
	}
	for (Block& b : pieces)
		if (b.heap) { b = std::move(heap); return; }
	pieces.push_back(std::move(heap));
}

// Anything that no longer hangs together with the ground comes down.
void Building::dropLoose(Result& out, uint32_t seed)
{
	std::unordered_set<uint64_t> todo;
	for (const Block& b : pieces) todo.insert(b.cells.begin(), b.cells.end());
	std::vector<uint64_t> edge;
	const uint64_t ground = cellOf({lo.x, lo.y, std::max(lo.z, base) + cell * 0.5f}) >> 40;
	for (uint64_t c : todo)
		if ((c >> 40) <= ground) edge.push_back(c);
	for (uint64_t c : edge) todo.erase(c);
	while (!edge.empty())
	{
		const uint64_t c = edge.back();
		edge.pop_back();
		for (int x = -1; x <= 1; x++)
			for (int y = -1; y <= 1; y++)
				for (int z = -1; z <= 1; z++)
				{
					const uint64_t near = c + uint64_t(x) + (uint64_t(y) << 20) + (uint64_t(z) << 40);
					if (todo.erase(near)) edge.push_back(near);
				}
	}
	if (todo.empty()) return;
	// Everything loose, and the trim and lining on it, becomes a few pieces.
	Raw raw;
	V3 a{1e9f, 1e9f, 1e9f}, z{-1e9f, -1e9f, -1e9f};
	for (Block& b : pieces)
	{
		if (b.heap) continue;
		const size_t was = b.soup.size();
		b.soup.erase(std::remove_if(b.soup.begin(), b.soup.end(), [&](const Tri& t) {
			const V3 m = (t.a.p + t.b.p + t.c.p) * (1 / 3.0f);
			const Role role = parts[t.section].role;
			bool loose = todo.count(cellOf(m)) > 0;
			if (!thick(role) && !loose)
			{
				// Look around: what does it sit on?
				bool held = false;
				for (int k = 0; k < 27 && !held; k++)
				{
					const V3 p = m + V3{float(k % 3 - 1), float(k / 3 % 3 - 1), float(k / 9 - 1)} * cell;
					const uint64_t c = cellOf(p);
					if (todo.count(c)) loose = true;
					else for (const Block& o : pieces) held |= std::binary_search(o.cells.begin(), o.cells.end(), c);
				}
				loose = loose && !held;
			}
			if (!loose) return false;
			if (role == Role::Glass) out.shards.push_back({m, faceNormal(t), areaOf(t)});
			Poly p;
			p.v = {t.a, t.b, t.c};
			p.tag = {Uncut, Uncut, Uncut};
			p.n = faceNormal(t);
			p.section = t.section;
			grow(a, z, t.a.p); grow(a, z, t.b.p); grow(a, z, t.c.p);
			raw.polys.push_back(std::move(p));
			return true;
		}), b.soup.end());
		if (b.soup.size() != was) b.dirty = b.solid = true;
	}
	if (raw.polys.empty()) return;
	const V3 size = z - a;
	const float step = std::max(1.5f, std::cbrt(std::max(1.0f, size.x * size.y * size.z) / 14));
	std::map<Key3, Raw> parted;
	Dice dice(uint64_t(seed) * 31337 + 3);
	const V3 shift{dice.in(0, step), dice.in(0, step), dice.in(0, step)};
	for (Poly& p : raw.polys)
	{
		V3 m;
		for (const Vertex& v : p.v) m = m + v.p;
		m = m * (1 / float(p.v.size())) - a + shift;
		parted[Key3{int(m.x / step), int(m.y / step), int(m.z / step)}].polys.push_back(std::move(p));
	}
	std::vector<Raw> raws;
	for (auto& r : parted) raws.push_back(std::move(r.second));
	for (Chunk& c : finish(raws, true)) out.chunks.push_back(std::move(c));
	refresh();
}
} // namespace zbreak
