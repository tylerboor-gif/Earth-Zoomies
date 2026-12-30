#pragma once

#include <cmath>

/** Whether a step went through an oval gate. Plain C++, so that Tests/gate_test.cpp can run without Unreal. */
namespace wonders
{
	struct Vec { double x = 0, y = 0, z = 0; };
	inline Vec operator-(const Vec& a, const Vec& b) { return { a.x - b.x, a.y - b.y, a.z - b.z }; }
	inline double dot(const Vec& a, const Vec& b) { return a.x * b.x + a.y * b.y + a.z * b.z; }

	/** An oval in space. Through, wide and high are unit vectors at right angles. */
	struct Gate
	{
		Vec middle, through, wide, high;
		double radiusWide = 1, radiusHigh = 1;
	};

	/** 0: not through it. 1: through it along `through`. -1: through it the other way. */
	inline int crossed(const Gate& gate, const Vec& from, const Vec& to)
	{
		const Vec a = from - gate.middle, b = to - gate.middle;
		const double before = dot(a, gate.through), after = dot(b, gate.through);
		if (before == 0 || before * after > 0) return 0;
		const double share = before / (before - after);
		const Vec at = { a.x + (b.x - a.x) * share, a.y + (b.y - a.y) * share, a.z + (b.z - a.z) * share };
		const double w = dot(at, gate.wide) / gate.radiusWide, h = dot(at, gate.high) / gate.radiusHigh;
		if (w * w + h * h > 1) return 0;
		return before < 0 ? 1 : -1;
	}
}
