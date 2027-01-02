#include "houses.h"
#include "test.h"
#include <chrono>
#include <cstddef>
#include <cstring>
using namespace zbreak;

namespace
{
float area(const Tri& t) { return 0.5f * length(cross(t.b.p - t.a.p, t.c.p - t.a.p)); }
float skinArea(const Building& b, Role role)
{
	float a = 0;
	for (const Block& k : b.blocks())
		for (const Tri& t : k.soup)
			if (!k.heap && b.sections()[t.section].role == role) a += area(t);
	return a;
}
double ms(std::chrono::steady_clock::time_point t) { return std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t).count(); }
bool finite(const Soup& s)
{
	for (const Tri& t : s)
		for (const Vertex* v : {&t.a, &t.b, &t.c})
			if (!std::isfinite(v->p.x + v->p.y + v->p.z + v->n.x + v->n.y + v->n.z + v->u + v->v)) return false;
	return true;
}
Hit front(float x, float z, float r, uint32_t seed) { return {{x, 0, z}, {0, -1, 0}, r, seed}; }
} // namespace

int main()
{
	{
		// The second set of numbers: whole ones stay exact, a picture laid over everything stays in place.
		Shape shape = houses::gabled();
		for (Tri& t : shape.skin)
			for (Vertex* v : {&t.a, &t.b, &t.c}) { v->s = 1234567; v->t = v->p.x * 2 + v->p.z * 3; }
		Building b(shape);
		const Result r = b.strike(front(6.5f, 3, 1.1f, 7));
		int seen = 0;
		bool right = true;
		auto look = [&](const Soup& soup, V3 centre, const V3* axis)
		{
			for (const Tri& t : soup)
			{
				if (t.section >= shape.sections.size()) continue;
				for (const Vertex* v : {&t.a, &t.b, &t.c})
				{
					const V3 p = axis ? centre + axis[0] * v->p.x + axis[1] * v->p.y + axis[2] * v->p.z : v->p;
					right = right && v->s == 1234567 && std::fabs(v->t - (p.x * 2 + p.z * 3)) < 0.01f;
					seen++;
				}
			}
		};
		for (const Block& k : b.blocks()) look(k.soup, {}, nullptr);
		for (const Chunk& c : r.chunks) look(c.mesh, c.centre, &c.axis[0]);
		CHECK(right && seen > 100 && !r.chunks.empty());
	}
	{
		Building b(houses::gabled());
		const float wall = skinArea(b, Role::Wall), roof = skinArea(b, Role::Roof), room = skinArea(b, Role::Lining);
		CHECK(room > (wall + roof) * 0.85f && room < (wall + roof) * 1.5f); // walls between rooms too
		CHECK(b.storeys() == 2);
		CHECK(skinArea(b, Role::Floor) > 200);
		const Result r = b.strike(front(6.5f, 3, 1.1f, 7));
		const float gone = wall - skinArea(b, Role::Wall);
		CHECK(gone > 1.2f && gone < 9);
		CHECK(r.chunks.size() >= 4 && r.chunks.size() <= 15);
		CHECK(!r.collapsed);
		CHECK(skinArea(b, Role::Rim) > 0.5f);
		CHECK(std::fabs(roof - skinArea(b, Role::Roof)) < 0.01f);
		// What came loose is what the wall lost.
		float loose = 0;
		for (const Chunk& c : r.chunks)
		{
			CHECK(finite(c.mesh) && c.mass > 0 && c.half.x > 0.05f && c.half.x < 1.3f);
			for (const Tri& t : c.mesh) if (t.section == houses::Siding) loose += area(t);
		}
		// Its ragged edge reaches a little beyond the cut, on both sides.
		CHECK(loose > gone * 0.95f && loose < gone * 1.6f);
		// Put back in place, every chunk lies where the wall was.
		for (const Chunk& c : r.chunks)
			for (const Tri& t : c.mesh)
			{
				const V3 p = c.centre + c.axis[0] * t.a.p.x + c.axis[1] * t.a.p.y + c.axis[2] * t.a.p.z;
				CHECK(p.y > -0.01f && p.y < 3 && p.x > 3 && p.x < 10);
			}
		// Nothing far from the blast is redrawn.
		int dirty = 0;
		for (Block& k : b.blocks()) k.dirty = false;
		b.strike(front(1.5f, 1.5f, 0.6f, 3));
		for (Block& k : b.blocks()) dirty += k.dirty;
		CHECK(dirty > 0 && dirty < int(b.blocks().size()));
	}
	{
		Building w(houses::gabled());
		const float wall = skinArea(w, Role::Wall), glass = skinArea(w, Role::Glass);
		const Result boom = w.strike({{6, 4, 3}, {0, 0, 1}, 5, 1, true});
		CHECK(boom.chunks.empty() && !boom.shards.empty() && skinArea(w, Role::Glass) < glass && std::fabs(skinArea(w, Role::Wall) - wall) < 0.001f);
	}
	{
		// The same hits give the same ruin, so damage can come back.
		Building a(houses::gabled()), b(houses::gabled());
		for (uint32_t i = 0; i < 9; i++) { a.strike(front(float(i) * 1.3f + 1, 2, 0.9f, i)); b.strike(front(float(i) * 1.3f + 1, 2, 0.9f, i)); }
		bool same = a.triangles() == b.triangles();
		for (size_t i = 0; same && i < a.blocks().size(); i++)
		{
			const Soup &x = a.blocks()[i].soup, &y = b.blocks()[i].soup;
			same = x.size() == y.size();
			for (size_t k = 0; same && k < x.size(); k++) same = x[k].section == y[k].section && !std::memcmp(&x[k], &y[k], offsetof(Tri, section));
		}
		CHECK(same);
	}
	{
		// With the upper floor down on it, the lower one can't stand on two walls: no heap hangs in the air.
		Building b(houses::gabled());
		int upper = 0, lower = 0;
		uint32_t seed = 0;
		for (bool fell = false; upper < 60 && !fell; upper++)
		{
			const float lap = std::fmod(float(upper) * 1.5f, 44.0f);
			fell = b.strike(lap < 13 ? Hit{{lap, 0, 4.6f}, {0, -1, 0}, 1.1f, seed++} : lap < 22 ? Hit{{13, lap - 13, 4.6f}, {1, 0, 0}, 1.1f, seed++}
				: lap < 35 ? Hit{{35 - lap, 9, 4.6f}, {0, 1, 0}, 1.1f, seed++} : Hit{{0, 44 - lap, 4.6f}, {-1, 0, 0}, 1.1f, seed++}).collapsed;
		}
		CHECK(upper < 60);
		for (bool fell = false; lower < 40 && !fell; lower++) fell = b.strike({{std::fmod(float(lower) * 1.5f, 13.0f), 0, 1.4f}, {0, -1, 0}, 1.1f, seed++}).collapsed;
		printf("upper floor: fell after %d hits, the lower one after %d more\n", upper, lower);
		CHECK(lower < 12);
		float top = 0;
		for (const Block& k : b.blocks()) for (const Tri& t : k.soup) top = std::max(top, t.a.p.z);
		CHECK(top < 4.5f);
	}
	{
		// Floors end at the walls of their own storey, and so does the heap on them.
		Building b(houses::stepped());
		const auto wide = [&] {
			float out = 0;
			for (const Block& k : b.blocks())
				for (const Tri& t : k.soup)
					for (const Vertex* v : {&t.a, &t.b, &t.c})
						if (v->p.z > 81.5f) out = std::max({out, 4 - v->p.x, v->p.x - 20, 6 - v->p.y, v->p.y - 22});
			return out;
		};
		size_t floors = 0;
		for (const Block& k : b.blocks()) for (const Tri& t : k.soup) floors += t.section == b.floorSection() && t.a.p.z > 81.5f;
		CHECK(wide() < 0.05f && floors >= 2 * 18);
		bool fell = false;
		for (uint32_t i = 0; i < 64 && !fell; i++)
		{
			const float lap = std::fmod(float(i) * 3.5f, 64.0f);
			fell = b.strike(lap < 16 ? Hit{{4 + lap, 6, 122}, {0, -1, 0}, 3, i} : lap < 32 ? Hit{{20, lap - 10, 122}, {1, 0, 0}, 3, i}
				: lap < 48 ? Hit{{52 - lap, 22, 122}, {0, 1, 0}, 3, i} : Hit{{4, 70 - lap, 122}, {-1, 0, 0}, 3, i}).collapsed;
		}
		printf("stepped tower: %zu triangles of floor above the terrace, %.1f m beyond its walls after the fall\n", floors, wide());
		CHECK(fell && wide() < 2.5f);
	}
	{
		// Cutting round the ground floor brings the house down.
		Building b(houses::gabled());
		bool fell = false;
		int hits = 0;
		size_t most = 0;
		for (uint32_t i = 0; i < 60 && !fell; i++)
		{
			const float along = float(i) * 1.5f;
			const float lap = std::fmod(along, 44.0f);
			Hit h = lap < 13 ? Hit{{lap, 0, 1.5f}, {0, -1, 0}, 1.1f, i} : lap < 22 ? Hit{{13, lap - 13, 1.5f}, {1, 0, 0}, 1.1f, i}
				: lap < 35 ? Hit{{35 - lap, 9, 1.5f}, {0, 1, 0}, 1.1f, i} : Hit{{0, 44 - lap, 1.5f}, {-1, 0, 0}, 1.1f, i};
			const Result r = b.strike(h);
			most = std::max(most, r.chunks.size());
			fell = r.collapsed;
			hits++;
		}
		printf("house: fell after %d hits, %zu chunks\n", hits, most);
		CHECK(fell && hits > 5 && hits < 30);
		CHECK(most < 90);
		// It leaves a heap that stays, of its own walls and roof, no higher than a man or two, and near where it stood.
		Soup heap;
		float loose = 0;
		for (const Block& k : b.blocks())
		{
			if (k.heap) { if (k.soup.size() > heap.size()) heap = k.soup; }
			else for (const Tri& t : k.soup) loose += t.section == houses::Shingle ? area(t) : 0;
		}
		CHECK(loose < 1 && heap.size() > 300 && heap.size() < 90000 && finite(heap));
		bool roof = false, near = true;
		size_t out = 0;
		float top = 0;
		for (const Tri& t : heap)
		{
			roof |= t.section == houses::Shingle;
			top = std::max(top, t.a.p.z);
			out += t.a.p.x < -5 || t.a.p.x > 18 || t.a.p.y < -5 || t.a.p.y > 14;
			near = near && t.a.p.x > -16 && t.a.p.x < 29 && t.a.p.y > -16 && t.a.p.y < 25;
		}
		printf("heap: %zu triangles, %.1f m high\n", heap.size(), double(top));
		CHECK(out < heap.size() / 20); // only bits fly across the lawn
		CHECK(roof && near && top > 0.8f && top < 5.5f);
		// It can be blown away too, and never comes down again by itself.
		const Result again = b.strike({{6, 4, 1}, {0, 0, 1}, 1.5f, 5});
		CHECK(!again.collapsed);
		size_t rest = 0;
		for (const Block& k : b.blocks()) if (k.heap && !k.spilt) rest = std::max(rest, k.soup.size());
		CHECK(rest < heap.size() && rest > 0);
	}
	{
		// A hole in a roof shows what the roof was nailed to, and what fell through lies on the floor below.
		for (const float rise : {0.01f, 3.0f})
		{
			Building b(houses::gabled(13, 9, 5.8f, rise));
			const float z = 5.8f + rise * 0.5f;
			const Result r = b.strike({{5, 2.25f, z}, unit({0, -rise, 4.5f}), 1.1f, 9});
			CHECK(!r.collapsed && r.chunks.size() >= 5);
			float beams = 0;
			size_t lies = 0, floats = 0;
			for (const Block& k : b.blocks())
				for (const Tri& t : k.soup)
				{
					const V3 m = (t.a.p + t.b.p + t.c.p) * (1 / 3.0f);
					if (t.section == b.debrisSection() && !k.heap && m.z > z - 1.2f) beams += area(t);
					if (!k.spilt) continue;
					// On a floor: at 0, 2.9 or 5.8 metres.
					const float over = std::fmod(m.z + 0.1f, 2.9f);
					over < 1.3f ? lies++ : floats++;
				}
			printf("roof %.1f m high: %.1f square metres of beams in the hole, %zu triangles of rubble below it, %zu elsewhere\n", double(rise), double(beams), lies, floats);
			CHECK(beams > 1.5f && lies > 200 && floats * 20 < lies);
		}
	}
	{
		// A ring cut out of the top leaves nothing hanging in the air.
		Shape s = houses::gabled(4, 4, 8.7f, 1);
		Building b(s);
		bool fell = false;
		for (uint32_t i = 0; i < 16; i++)
		{
			const V3 n[4] = {{0, -1, 0}, {1, 0, 0}, {0, 1, 0}, {-1, 0, 0}};
			const V3 at[4] = {{2, 0, 5}, {4, 2, 5}, {2, 4, 5}, {0, 2, 5}};
			const V3 to = at[i % 4] + cross({0, 0, 1}, n[i % 4]) * (i < 8 ? 1.2f : -1.2f);
			const Result r = b.strike({to, n[i % 4], 1.5f, i});
			for (const Chunk& c : r.chunks) fell |= c.fell;
		}
		CHECK(fell);
		CHECK(skinArea(b, Role::Roof) < 0.5f);
	}
	{
		auto t = std::chrono::steady_clock::now();
		Building b(houses::tower());
		const double wake = ms(t);
		double worst = 0, drop = 0;
		size_t draws = b.blocks().size(), start = b.triangles();
		bool fell = false;
		size_t most = 0;
		for (uint32_t i = 0; i < 200 && !fell; i++)
		{
			t = std::chrono::steady_clock::now();
			const Result r = b.strike(front(std::fmod(float(i) * 3.1f, 40.0f), 90 + float(i / 13) * 1.0f, 3, i));
			(r.collapsed ? drop : worst) = std::max(r.collapsed ? drop : worst, ms(t));
			fell = r.collapsed;
			most = std::max(most, r.chunks.size());
		}
		printf("tower: %zu triangles in %zu blocks, wake %.0f ms, worst hit %.1f ms, collapse %.0f ms, %zu chunks\n", start, draws, wake, worst, drop, most);
		CHECK(fell);
		CHECK(b.triangles() > start / 3);
	}
	{
		// A tower tired out by hits high up breaks there, not at the street.
		Building b(houses::tower());
		Result last;
		for (int i = 0; i < 400 && !last.collapsed; i++)
		{
			const float along = float(i % 5) * 2 + 1;
			last = b.strike({{along, 0, 82 + float(i / 5 % 2) * 2}, {0, -1, 0}, 1.5f, uint32_t(i + 1)});
		}
		CHECK(last.collapsed);
		CHECK(last.fellFrom > 70 && last.fellFrom < 95);
		float top = 0;
		for (const Block& k : b.blocks())
			if (!k.heap) top = std::max(top, k.hi.z);
		CHECK(top > 60 && top < 100);
	}
	{
		// Odd input: nothing, slivers, unknown sections, holes that overlap.
		Shape none;
		Building b(none);
		CHECK(!b.strike({}).any());
		Shape s = houses::gabled();
		s.skin.push_back({s.skin[0].a, s.skin[0].a, s.skin[0].b, 0});
		s.skin.push_back({s.skin[0].a, s.skin[0].b, s.skin[0].c, 99});
		Building c(s);
		for (uint32_t i = 0; i < 300; i++)
		{
			Dice d(i);
			const Result r = c.strike({{d.in(-2, 15), d.in(-2, 11), d.in(-1, 10)}, {d.in(-1, 1), d.in(-1, 1), d.in(-1, 1)}, d.in(0, 3), i});
			for (const Chunk& k : r.chunks) CHECK(finite(k.mesh));
		}
		for (const Block& k : c.blocks()) CHECK(finite(k.soup));
	}
	{
		std::vector<Loop> l = {{{{{0, 0}}, {{10, 0}}, {{10, 10}}, {{0, 10}}}}, {{{{3, 3}}, {{7, 3}}, {{7, 7}}, {{3, 7}}}}};
		std::vector<std::array<float, 2>> p;
		std::vector<int> k;
		CHECK(triangulate(l, p, k));
		float a = 0;
		for (size_t i = 0; i + 2 < k.size(); i += 3)
		{
			const auto &x = p[size_t(k[i])], &y = p[size_t(k[i + 1])], &z = p[size_t(k[i + 2])];
			a += ((y[0] - x[0]) * (z[1] - x[1]) - (y[1] - x[1]) * (z[0] - x[0])) / 2;
		}
		CHECK(std::fabs(a - 84) < 0.01f);
	}
	return done("break");
}
