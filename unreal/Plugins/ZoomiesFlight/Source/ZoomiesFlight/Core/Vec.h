#pragma once
// Plain maths for the flight model. Metres, in Unreal's axes: X forward, Y right, Z up,
// so cross(up, forward) is right. No Unreal types here: this folder compiles on its own.
#include <algorithm>
#include <cmath>

namespace zoomies {

struct Vec {
  double x = 0, y = 0, z = 0;
};

inline Vec operator+(Vec a, Vec b) { return {a.x + b.x, a.y + b.y, a.z + b.z}; }
inline Vec operator-(Vec a, Vec b) { return {a.x - b.x, a.y - b.y, a.z - b.z}; }
inline Vec operator-(Vec a) { return {-a.x, -a.y, -a.z}; }
inline Vec operator*(Vec a, double s) { return {a.x * s, a.y * s, a.z * s}; }
inline Vec& operator+=(Vec& a, Vec b) { return a = a + b; }
inline Vec& operator-=(Vec& a, Vec b) { return a = a - b; }
inline double dot(Vec a, Vec b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
inline Vec cross(Vec a, Vec b) { return {a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x}; }
inline double length(Vec a) { return std::sqrt(dot(a, a)); }
inline Vec unit(Vec a, Vec otherwise = {1, 0, 0}) {
  const double size = length(a);
  return size > 1e-9 ? a * (1 / size) : otherwise;
}
/** The part of a that lies in the plane whose normal is n. */
inline Vec flatten(Vec a, Vec n) { return a - n * dot(a, n); }
/** Turns v about a unit axis. About up, a positive angle turns forward towards right. */
inline Vec turn(Vec v, Vec axis, double angle) {
  const double c = std::cos(angle), s = std::sin(angle);
  return v * c + cross(axis, v) * s + axis * (dot(axis, v) * (1 - c));
}
inline Vec anySideways(Vec up) { return unit(flatten(std::fabs(up.x) < 0.9 ? Vec{1, 0, 0} : Vec{0, 1, 0}, up)); }

inline double clamp(double v, double low, double high) { return v < low ? low : v > high ? high : v; }
inline double lerp(double a, double b, double t) { return a + (b - a) * t; }
inline double ramp(double v, double low, double high) {
  const double t = clamp((v - low) / (high - low), 0, 1);
  return t * t * (3 - 2 * t);
}
inline double approach(double v, double goal, double step) { return v + clamp(goal - v, -step, step); }
/** Share of a gap closed in dt at this rate. The same at any frame rate. */
inline double closing(double rate, double dt) { return 1 - std::exp(-rate * dt); }

}  // namespace zoomies
