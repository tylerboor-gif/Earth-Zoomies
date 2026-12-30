#pragma once
// The shapes of the quests, made by formula: rings, signs, bowls, flames and bolts of lightning. Metres, in Unreal's axes.
// Unreal shows the side of a triangle from which its corners run clockwise; add() turns each triangle that way.
#include <utility>
#include <vector>

#include "QuestList.h"
#include "QuestVec.h"

namespace zquest {

struct Mesh {
  std::vector<Vec> at, normal;
  std::vector<float> u, v;
  std::vector<float> shade;   // the material multiplies its light by this
  std::vector<int> corners;

  int point(Vec p, Vec n, double pu = 0, double pv = 0, double s = 1) {
    at.push_back(p);
    normal.push_back(unit(n));
    u.push_back(static_cast<float>(pu));
    v.push_back(static_cast<float>(pv));
    shade.push_back(static_cast<float>(s));
    return static_cast<int>(at.size()) - 1;
  }
  void add(int a, int b, int c) {
    const Vec seen = cross(at[b] - at[a], at[c] - at[a]);
    if (dot(seen, seen) < 1e-14) return;
    if (dot(seen, normal[a] + normal[b] + normal[c]) > 0) std::swap(b, c);
    corners.insert(corners.end(), {a, b, c});
  }
  void quad(int a, int b, int c, int d) { add(a, b, c); add(a, c, d); }
  void join(const Mesh& other) {
    const int first = static_cast<int>(at.size());
    at.insert(at.end(), other.at.begin(), other.at.end());
    normal.insert(normal.end(), other.normal.begin(), other.normal.end());
    u.insert(u.end(), other.u.begin(), other.u.end());
    v.insert(v.end(), other.v.begin(), other.v.end());
    shade.insert(shade.end(), other.shade.begin(), other.shade.end());
    for (const int corner : other.corners) corners.push_back(first + corner);
  }
};

/** A ring to fly through along X. */
inline Mesh ringShape(double radius, double thick, int around = 72, int across = 10) {
  Mesh mesh;
  for (int i = 0; i <= around; ++i) {
    const double a = Tau * i / around;
    const Vec out = {0, std::cos(a), std::sin(a)};
    for (int k = 0; k <= across; ++k) {
      const double b = Tau * k / across;
      const Vec n = out * std::cos(b) + Vec{1, 0, 0} * std::sin(b);
      mesh.point(out * radius + n * thick, n, double(i) / around, double(k) / across);
    }
  }
  const int row = across + 1;
  for (int i = 0; i < around; ++i) for (int k = 0; k < across; ++k) mesh.quad(i * row + k, i * row + k + 1, (i + 1) * row + k + 1, (i + 1) * row + k);
  return mesh;
}

/** A flat round sheet in a ring, for the light in it. U runs from the middle (0) to the edge (1), V around. */
inline Mesh discShape(double radius, int around = 48) {
  Mesh mesh;
  for (int i = 0; i <= around; ++i) {
    const double a = Tau * i / around;
    mesh.point({0, 0, 0}, {1, 0, 0}, 0, double(i) / around);
    mesh.point(Vec{0, std::cos(a), std::sin(a)} * radius, {1, 0, 0}, 1, double(i) / around);
  }
  for (int i = 0; i < around; ++i) mesh.add(i * 2, i * 2 + 1, i * 2 + 3);
  return mesh;
}

/** A turned shape standing on z = 0: pairs of radius and height, from the bottom up. V runs from 0 at the bottom to 1. */
inline Mesh turnedShape(const std::vector<std::pair<double, double>>& profile, int around = 36) {
  Mesh mesh;
  const double low = profile.front().second, tall = std::max(1e-6, profile.back().second - low);
  for (std::size_t s = 0; s + 1 < profile.size(); ++s) {
    const auto [r0, z0] = profile[s];
    const auto [r1, z1] = profile[s + 1];
    const int first = static_cast<int>(mesh.at.size());
    for (int i = 0; i <= around; ++i) {
      const double a = Tau * i / around;
      const Vec out = {std::cos(a), std::sin(a), 0}, n = out * (z1 - z0) + Vec{0, 0, r0 - r1};
      mesh.point(out * r0 + Vec{0, 0, z0}, n, double(i) / around, (z0 - low) / tall);
      mesh.point(out * r1 + Vec{0, 0, z1}, n, double(i) / around, (z1 - low) / tall);
    }
    for (int i = 0; i < around; ++i) mesh.quad(first + i * 2, first + i * 2 + 1, first + i * 2 + 3, first + i * 2 + 2);
  }
  return mesh;
}

/** A bronze fire bowl on a foot, 3 metres high. */
inline Mesh bowlShape() {
  return turnedShape({{1.5, 0}, {1.5, .25}, {1.15, .4}, {.42, .8}, {.34, 1.3}, {.5, 1.6}, {1.3, 1.95}, {1.85, 2.5}, {2.0, 3.0}, {1.85, 3.0}, {1.6, 2.5}, {.6, 2.15}, {0, 2.1}});
}

/** A flame: a drop with its point up, one metre high and as wide as its height times `wide`. */
inline Mesh flameShape(double wide = .5) {
  std::vector<std::pair<double, double>> profile;
  constexpr int Steps = 14;
  for (int i = 0; i <= Steps; ++i) {
    const double h = double(i) / Steps;
    profile.push_back({wide * .5 * std::sin(std::pow(h, .55) * Tau / 2) * (1 - h * .4), h});
  }
  Mesh mesh = turnedShape(profile, 28);
  for (std::size_t i = 0; i < mesh.at.size(); ++i) mesh.normal[i] = unit(mesh.at[i] - Vec{0, 0, .4});
  return mesh;
}

/** The prize: flames inside each other, these many metres high. */
inline constexpr double FlameSizes[3] = {7.4, 5.2, 3.2};

inline Mesh ballShape(double radius, int around = 24) {
  std::vector<std::pair<double, double>> profile;
  for (int i = 0; i <= around / 2; ++i) {
    const double a = Tau / 2 * i / (around / 2);
    profile.push_back({radius * std::sin(a), -radius * std::cos(a)});
  }
  Mesh mesh = turnedShape(profile, around);
  for (std::size_t i = 0; i < mesh.at.size(); ++i) mesh.normal[i] = unit(mesh.at[i], {0, 0, mesh.at[i].z > 0 ? 1.0 : -1.0});
  return mesh;
}

/** Crossed upright sheets for a shaft of light. U runs across, V from the foot (0) to the top (1). */
inline Mesh shaftShape(double wide, double tall, int sheets = 3) {
  Mesh mesh;
  for (int i = 0; i < sheets; ++i) {
    const double a = Tau / 2 * i / sheets;
    const Vec across = Vec{std::cos(a), std::sin(a), 0} * (wide / 2), n = {-std::sin(a), std::cos(a), 0};
    const int first = mesh.point(across * -1, n, 0, 0);
    mesh.point(across, n, 1, 0);
    mesh.point(across + Vec{0, 0, tall}, n, 1, 1);
    mesh.point(across * -1 + Vec{0, 0, tall}, n, 0, 1);
    mesh.quad(first, first + 1, first + 2, first + 3);
  }
  return mesh;
}

using Outline = std::vector<std::pair<double, double>>;  // right and up, in turn around a piece without dents

/** The pieces of a sign one metre high, seen from the front. */
inline std::vector<Outline> outlines(Shape shape) {
  std::vector<Outline> pieces;
  const auto round = [](double angle, double r) { return std::pair<double, double>(std::sin(angle) * r, std::cos(angle) * r); };
  switch (shape) {
    case Shape::Sun: {
      Outline disc;
      for (int i = 0; i < 32; ++i) disc.push_back(round(Tau * i / 32, .27));
      pieces.push_back(disc);
      for (int i = 0; i < 12; ++i) {
        const double a = Tau * i / 12;
        pieces.push_back({round(a - .13, .32), round(a, i % 2 ? .43 : .5), round(a + .13, .32)});
      }
      break;
    }
    case Shape::Moon: {
      // Between two circles: the outer one, and one that bites into it from the right. They meet at the horns.
      constexpr double Outer = .5, Inner = .41, Shift = .2;
      const double meet = std::acos((Shift * Shift + Outer * Outer - Inner * Inner) / (2 * Shift * Outer));
      const double inner = std::acos((Shift * Shift + Inner * Inner - Outer * Outer) / (2 * Shift * Inner));
      constexpr int Steps = 22;
      const auto edge = [&](double t) { const double a = meet + (Tau - 2 * meet) * t; return std::pair<double, double>(std::cos(a) * Outer, std::sin(a) * Outer); };
      const auto bite = [&](double t) { const double a = (Tau / 2 - inner) + 2 * inner * t; return std::pair<double, double>(Shift + std::cos(a) * Inner, std::sin(a) * Inner); };
      for (int i = 0; i < Steps; ++i) pieces.push_back({edge(double(i) / Steps), edge(double(i + 1) / Steps), bite(double(i + 1) / Steps), bite(double(i) / Steps)});
      break;
    }
    case Shape::Star: {
      Outline middle;
      for (int i = 0; i < 5; ++i) {
        const double a = Tau * i / 5;
        middle.push_back(round(a + Tau / 10, .205));
        pieces.push_back({round(a - Tau / 10, .205), round(a, .5), round(a + Tau / 10, .205)});
      }
      pieces.push_back(middle);
      break;
    }
    case Shape::Bolt:
      pieces.push_back({{.02, .5}, {-.24, -.04}, {-.03, -.04}, {.24, .5}});
      pieces.push_back({{-.03, -.04}, {-.14, -.5}, {.25, .10}, {.04, .10}});
      break;
  }
  return pieces;
}

/** A sign cut out of a plate, facing along X both ways, its middle at the origin. */
inline Mesh signShape(Shape shape, double size, double thick) {
  Mesh mesh;
  for (const Outline& piece : outlines(shape)) {
    Vec centre;
    for (const auto& [y, z] : piece) centre = centre + Vec{0, y, z} * (size / piece.size());
    for (const double side : {-1.0, 1.0}) {
      const int first = static_cast<int>(mesh.at.size());
      for (const auto& [y, z] : piece) mesh.point({side * thick / 2, y * size, z * size}, {side, 0, 0}, y + .5, z + .5);
      for (int i = 1; i + 1 < static_cast<int>(piece.size()); ++i) mesh.add(first, first + i, first + i + 1);
    }
    for (std::size_t i = 0; i < piece.size(); ++i) {
      const Vec a = Vec{0, piece[i].first, piece[i].second} * size, b = Vec{0, piece[(i + 1) % piece.size()].first, piece[(i + 1) % piece.size()].second} * size;
      const Vec half = {thick / 2, 0, 0};
      Vec n = cross(b - a, {1, 0, 0});
      if (dot(n, a - centre) < 0) n = n * -1;
      const int first = mesh.point(a - half, n, 0, 0, .5);
      mesh.point(b - half, n, 0, 0, .5);
      mesh.point(b + half, n, 0, 0, .5);
      mesh.point(a + half, n, 0, 0, .5);
      mesh.quad(first, first + 1, first + 2, first + 3);
    }
  }
  return mesh;
}

/** Lightning from one place to another: a jagged path of flat strips, with branches. */
inline Mesh boltShape(Vec from, Vec to, double thick, unsigned seed, int branches = 3) {
  Mesh mesh;
  const auto chance = [&seed](double low, double high) {
    seed = seed * 1664525u + 1013904223u;
    return low + (high - low) * ((seed >> 8) & 0xffff) / 65535.0;
  };
  const Vec way = unit(to - from);
  const Vec side = unit(cross(way, std::fabs(way.z) < .9 ? Vec{0, 0, 1} : Vec{1, 0, 0})), other = cross(way, side);
  const double reach = away(from, to);
  const int steps = std::max(3, static_cast<int>(reach / 14));
  Vec before = from;
  for (int i = 1; i <= steps; ++i) {
    const double share = double(i) / steps, loose = i == steps ? 0 : reach * .035;
    const Vec next = from + way * (reach * share) + side * chance(-loose, loose) + other * chance(-loose, loose);
    for (const Vec& across : {side, other}) {
      const Vec half = across * (thick / 2), n = unit(cross(next - before, across));
      const int first = mesh.point(before - half, n, 0, 0);
      mesh.point(before + half, n, 1, 0);
      mesh.point(next + half, n, 1, 1);
      mesh.point(next - half, n, 0, 1);
      mesh.quad(first, first + 1, first + 2, first + 3);
    }
    if (branches > 0 && i > 1 && i < steps && chance(0, 1) < .35) {
      const Vec off = unit(way + side * chance(-1.2, 1.2) + other * chance(-1.2, 1.2));
      mesh.join(boltShape(next, next + off * (reach * chance(.12, .3)), thick * .5, seed, 0));
      --branches;
    }
    before = next;
  }
  return mesh;
}

}  // namespace zquest
