#pragma once
#include <cmath>

namespace flyermodel {

struct Point {
  double x = 0, y = 0, z = 0;
};
inline Point operator+(Point a, Point b) { return {a.x + b.x, a.y + b.y, a.z + b.z}; }
inline Point operator-(Point a, Point b) { return {a.x - b.x, a.y - b.y, a.z - b.z}; }
inline Point operator*(Point a, double s) { return {a.x * s, a.y * s, a.z * s}; }
inline double dot(Point a, Point b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
inline double size(Point a) { return std::sqrt(dot(a, a)); }
inline Point cross(Point a, Point b) { return {a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x}; }
inline Point mix(Point a, Point b, double t) { return a + (b - a) * t; }
inline Point unit(Point a, Point otherwise = {0, 1, 0}) {
  const double far = size(a);
  return far > 1e-9 ? a * (1 / far) : otherwise;
}

}  // namespace flyermodel
