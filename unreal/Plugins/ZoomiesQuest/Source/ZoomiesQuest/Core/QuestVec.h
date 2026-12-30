#pragma once
// Plain maths for the quests: metres, in Unreal's axes (x east, y south, z up). No Unreal types in this folder,
// so that Tests/run.sh can play a whole quest without the engine.
#include <algorithm>
#include <cmath>

namespace zquest {

constexpr double Tau = 6.283185307179586;

struct Vec {
  double x = 0, y = 0, z = 0;
};

inline Vec operator+(Vec a, Vec b) { return {a.x + b.x, a.y + b.y, a.z + b.z}; }
inline Vec operator-(Vec a, Vec b) { return {a.x - b.x, a.y - b.y, a.z - b.z}; }
inline Vec operator*(Vec a, double s) { return {a.x * s, a.y * s, a.z * s}; }
inline double dot(Vec a, Vec b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
inline Vec cross(Vec a, Vec b) { return {a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x}; }
inline double length(Vec a) { return std::sqrt(dot(a, a)); }
inline double away(Vec a, Vec b) { return length(a - b); }
inline Vec unit(Vec a, Vec otherwise = {1, 0, 0}) {
  const double size = length(a);
  return size > 1e-9 ? a * (1 / size) : otherwise;
}
/** The part of a that lies in the plane whose normal is n. */
inline Vec flatten(Vec a, Vec n) { return a - n * dot(a, n); }
inline Vec turn(Vec v, Vec axis, double angle) {
  const double c = std::cos(angle), s = std::sin(angle);
  return v * c + cross(axis, v) * s + axis * (dot(axis, v) * (1 - c));
}
/** How close the way from a to b comes to p. */
inline double closest(Vec p, Vec a, Vec b) {
  const Vec way = b - a;
  const double size = dot(way, way);
  const double share = size > 1e-12 ? std::clamp(dot(p - a, way) / size, 0.0, 1.0) : 0.0;
  return away(p, a + way * share);
}

}  // namespace zquest
