#include "Beam.h"
#include "test.h"
#include <cmath>
using namespace zbeam;

namespace
{
int count(const std::vector<Event>& e, What w)
{
	int n = 0;
	for (const Event& x : e) n += x.what == w;
	return n;
}
std::vector<Event> hold(Kind kind, float seconds, float fps, float sweep = 0)
{
	Brain b;
	std::vector<Event> e;
	for (int i = 0; i < int(std::lround(seconds * fps)); i++) b.step(1 / fps, {true, 5, kind, {sweep * float(i) / fps, 0, 0}, {0, 0, 1}, 20}, e);
	return e;
}
} // namespace

int main()
{
	// The same at any frame rate.
	for (float fps : {20.0f, 60.0f, 144.0f})
	{
		const int n = count(hold(Kind::Building, 3, fps), What::Burst);
		CHECK(n >= 10 && n <= 13);
		CHECK(count(hold(Kind::Car, 3, fps), What::Explode) == 1);
		CHECK(count(hold(Kind::Tree, 3, fps), What::Ignite) == 1 && count(hold(Kind::Tree, 3, fps), What::Topple) == 1);
		CHECK(count(hold(Kind::Tree, 0.3f, fps), What::Topple) == 0);
	}
	CHECK(count(hold(Kind::Building, 0.15f, 60), What::Burst) == 1);
	CHECK(count(hold(Kind::Building, 1, 60), What::Scorch) == 1);
	CHECK(count(hold(Kind::Building, 1, 60, 10), What::Scorch) > 15);
	CHECK(count(hold(Kind::Water, 1, 60), What::Scorch) == 0 && count(hold(Kind::Water, 1, 60), What::Steam) > 8);
	CHECK(count(hold(Kind::Ground, 1, 60), What::Crater) >= 4);
	{
		// One enormous frame is one bite.
		Brain b;
		std::vector<Event> e;
		b.step(5, {true, 1, Kind::Building, {}, {0, 0, 1}, 1}, e);
		b.step(5, {true, 1, Kind::Building, {}, {0, 0, 1}, 1}, e);
		CHECK(count(e, What::Burst) <= 2);
	}
	CHECK(bite(0) < 1 && bite(5000) == 3);
	for (float h : {3.0f, 12.0f, 40.0f})
	{
		Topple a, b;
		a.height = b.height = h;
		float ta = 0, tb = 0;
		while (!a.down && ta < 60) { a.step(1 / 144.0f); ta += 1 / 144.0f; }
		while (!b.down && tb < 60) { b.step(1 / 20.0f); tb += 1 / 20.0f; }
		printf("tree of %.0f m is down after %.1f s\n", double(h), double(ta));
		CHECK(ta > 1 && ta < 12 && std::fabs(ta - tb) < 0.3f);
	}
	{
		Motes m(100);
		zbreak::Dice d(1);
		for (int i = 0; i < 10; i++) m.burst(Bit::Grit, 50, {0, 0, 1}, {0, 0, 1}, 8, 0, d);
		CHECK(m.all().size() == 100);
		for (int i = 0; i < 30; i++) m.step(0.05f);
		bool above = true;
		for (const Mote& x : m.all()) above &= x.at.z >= 0;
		CHECK(above);
		for (int i = 0; i < 60; i++) m.step(0.05f);
		CHECK(m.all().empty());
		// Dust from a collapse rolls out over the ground and is gone after some seconds.
		m.burst(Bit::Dust, 40, {0, 0, 1}, {1, 0, -0.2f}, 9, 0, d, 2);
		for (int i = 0; i < 40; i++) m.step(0.05f);
		float far = 0, low = 9, high = 0;
		for (const Mote& x : m.all()) { far = std::max(far, x.at.x); low = std::min(low, x.at.z); high = std::max(high, x.at.z); }
		CHECK(m.all().size() == 40 && far > 3 && far < 12 && low > 0.5f && high < 6);
		for (int i = 0; i < 160; i++) m.step(0.05f);
		CHECK(m.all().empty());
	}
	{
		// A car goes up: parts of it a moment later, burning bits that draw smoke behind them, a dark cloud that climbs and drifts, and an end.
		Motes m(1100);
		zbreak::Dice d(4);
		m.explode({0, 0, 1}, 0, d);
		const size_t first = m.all().size();
		bool late = false;
		for (const Mote& x : m.all()) late |= x.age < 0;
		for (int i = 0; i < 40; i++) m.step(0.025f);
		size_t trails = 0;
		for (const Mote& x : m.all()) trails += x.bit == Bit::Smoke;
		CHECK(late && first < 220 && trails > 60 && m.all().size() < 1000);
		for (int i = 0; i < 100; i++) m.step(0.05f);
		float high = 0, drift = -99;
		for (const Mote& x : m.all())
			if (x.bit == Bit::Column) { high = std::max(high, x.at.z); drift = std::max(drift, x.at.x); }
		printf("explosion: %zu bits, its smoke is %.0f m up after 6 s\n", first, double(high));
		CHECK(high > 12 && high < 60 && drift > 4);
		for (int i = 0; i < 200; i++) m.step(0.05f);
		CHECK(m.all().empty());
	}
	{
		Book b(3);
		for (uint64_t k = 1; k <= 3; k++) b.open(k, Kind::Building).hits.push_back({});
		b.open(1, Kind::Building);
		b.open(4, Kind::Tree);
		CHECK(b.size() == 3 && b.find(1) && !b.find(2) && b.find(4)->kind == Kind::Tree);
		b.forget(1);
		CHECK(!b.find(1) && b.size() == 2);
	}
	return done("beam");
}
