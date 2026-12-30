// c++ -std=c++17 gate_test.cpp -o /tmp/gate_test && /tmp/gate_test
#include "../Source/ZoomiesWonders/Private/WonderGate.h"

#include <cstdio>
#include <random>

int main()
{
	using namespace wonders;
	// Babylon's sky gate: 52 by 36 metres, 170 up, leaning back 24 degrees. X east, Y south, Z up.
	const double tilt = 24 * 3.14159265358979 / 180, c = std::cos(tilt), s = std::sin(tilt);
	const Gate gate{ { 0, 0, 170 }, { 0, c, s }, { -1, 0, 0 }, { 0, -s, c }, 52, 36 };
	int bad = 0;
	const auto expect = [&bad](int found, int wanted, const char* what) { if (found != wanted) { ++bad; std::printf("wrong: %s gave %d, not %d\n", what, found, wanted); } };
	expect(crossed(gate, { 0, -10, 170 }, { 0, 10, 170 }), 1, "southwards through the middle");
	expect(crossed(gate, { 0, 10, 170 }, { 0, -10, 170 }), -1, "northwards through the middle");
	expect(crossed(gate, { 0, -10, 170 }, { 0, -1, 170 }), 0, "stopping short of it");
	expect(crossed(gate, { 60, -10, 170 }, { 60, 10, 170 }), 0, "past its side");
	expect(crossed(gate, { 0, -300, 170 }, { 0, 300, 170 }), 1, "in one very long step");
	expect(crossed(gate, { 0, 5, 200 }, { 0, 5, 140 }), -1, "falling through the leaning ring");
	expect(crossed(gate, { 0, 0, 260 }, { 0, 0, 220 }), 0, "falling, still above it");

	// Against the oval worked out another way: aim at a point of the ring's plane and see if it is inside.
	std::mt19937 r(1);
	std::uniform_real_distribution<double> d(-1.4, 1.4), far(1, 200);
	for (int i = 0; i < 100000; ++i)
	{
		const double w = d(r), h = d(r), size = std::hypot(w, h);
		if (std::abs(size - 1) < 1e-6) continue;
		const Vec at{ -w * 52, -s * h * 36, 170 + c * h * 36 };
		const Vec way{ d(r) * 0.5, c + d(r) * 0.2, s + d(r) * 0.2 };
		const double a = far(r), b = far(r);
		const Vec from{ at.x - way.x * a, at.y - way.y * a, at.z - way.z * a }, to{ at.x + way.x * b, at.y + way.y * b, at.z + way.z * b };
		if (crossed(gate, from, to) != (size < 1 ? 1 : 0) || crossed(gate, to, from) != (size < 1 ? -1 : 0)) ++bad;
	}
	std::printf("gates: %s\n", bad ? "WRONG" : "all 100007 flights right");
	return bad != 0;
}
