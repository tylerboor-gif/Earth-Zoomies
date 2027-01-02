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

/** One flat face of a cut stone: right, up, and how far it stands out. For a sign one metre high. */
struct Facet {
  Vec a, b, c;
};

/** The front of a sign as a cut stone, its rim at 0 and its ridges at `high`. */
inline std::vector<Facet> facets(Shape shape, double high) {
  std::vector<Facet> out;
  const auto flat = [](std::pair<double, double> p, double h = 0) { return Vec{p.first, p.second, h}; };
  const auto round = [](double angle, double r, double h) { return Vec{std::sin(angle) * r, std::cos(angle) * r, h}; };
  switch (shape) {
    case Shape::Sun: {
      // A dome of two rows of faces, and rays with a ridge.
      constexpr int Faces = 16;
      for (int i = 0; i < Faces; ++i) {
        const double a = Tau * i / Faces, b = Tau * (i + 1) / Faces, m = (a + b) / 2, l = a - Tau / Faces / 2;
        out.push_back({round(a, .27, 0), round(b, .27, 0), round(m, .17, high)});
        out.push_back({round(a, .27, 0), round(m, .17, high), round(l, .17, high)});
        out.push_back({round(l, .17, high), round(m, .17, high), {0, 0, high * 1.35}});
      }
      for (const Outline& ray : outlines(shape)) {
        if (ray.size() != 3) continue;
        const Vec left = flat(ray[0]), tip = flat(ray[1]), right = flat(ray[2]), ridge = (left + right) * .42 + tip * .16 + Vec{0, 0, high * .8};
        out.push_back({left, tip, ridge});
        out.push_back({tip, right, ridge});
        out.push_back({right, left, ridge});
      }
      break;
    }
    case Shape::Moon: {
      // Each piece runs from the outer edge (0, 1) to the bite (2, 3). Fewer and larger faces than the outline has.
      const std::vector<Outline> pieces = outlines(shape);
      const int count = static_cast<int>(pieces.size());
      for (int i = 0; i < count; ++i) {
        const Vec e0 = flat(pieces[i][0]), e1 = flat(pieces[i][1]), b1 = flat(pieces[i][2]), b0 = flat(pieces[i][3]);
        const auto ridge = [&](Vec e, Vec b, double t) { return e * .45 + b * .55 + Vec{0, 0, high * std::sqrt(std::sin(Tau / 2 * t))}; };
        const Vec m0 = ridge(e0, b0, double(i) / count), m1 = ridge(e1, b1, std::min(1.0, double(i + 1) / count));
        out.push_back({e0, e1, m0});
        out.push_back({e1, m1, m0});
        out.push_back({m0, m1, b0});
        out.push_back({m1, b1, b0});
      }
      break;
    }
    case Shape::Star:
      for (int i = 0; i < 5; ++i) {
        const double a = Tau * i / 5;
        const Vec middle = {0, 0, high * 1.3}, tip = round(a, .5, 0);
        out.push_back({middle, tip, round(a - Tau / 10, .205, 0)});
        out.push_back({middle, tip, round(a + Tau / 10, .205, 0)});
      }
      break;
    case Shape::Bolt: {
      const Vec a = {.02, .5, 0}, b = {-.24, -.04, 0}, c = {-.03, -.04, 0}, d = {-.14, -.5, 0}, e = {.25, .10, 0}, f = {.04, .10, 0}, g = {.24, .5, 0};
      const Vec over = {.03, .30, high}, under = {.0, .03, high};
      for (const Facet& one : {Facet{a, g, over}, {a, over, b}, {over, under, b}, {b, under, c}, {c, under, d}, {g, over, f}, {over, under, f}, {f, under, e}, {e, under, d}}) out.push_back(one);
      break;
    }
  }
  return out;
}

/** The edges of a sign one metre high, each a closed line. */
inline std::vector<Outline> borders(Shape shape) {
  const std::vector<Outline> pieces = outlines(shape);
  switch (shape) {
    case Shape::Moon: {
      Outline line;
      for (const Outline& piece : pieces) line.push_back(piece[0]);
      for (std::size_t i = pieces.size(); i-- > 0;) line.push_back(pieces[i][2]);
      return {line};
    }
    case Shape::Star: {
      Outline line;
      for (int i = 0; i < 5; ++i) line.insert(line.end(), {pieces[i][0], pieces[i][1]});
      return {line};
    }
    case Shape::Bolt: return {{{.02, .5}, {-.24, -.04}, {-.03, -.04}, {-.14, -.5}, {.25, .10}, {.04, .10}, {.24, .5}}};
    default: return pieces;
  }
}

/** A sign as a cut stone, the same from both sides along X, its middle at the origin. Its light is brightest along the ridges. */
inline Mesh signShape(Shape shape, double size, double thick) {
  Mesh mesh;
  const double high = thick * .5;
  for (const double side : {-1.0, 1.0}) {
    for (const Facet& one : facets(shape, high)) {
      const Vec corner[3] = {one.a, one.b, one.c};
      Vec at[3];
      for (int i = 0; i < 3; ++i) at[i] = {side * (thick * .25 + corner[i].z), corner[i].x * size, corner[i].y * size};
      Vec n = cross(at[1] - at[0], at[2] - at[0]);
      if (n.x * side < 0) n = n * -1;
      int first = 0;
      for (int i = 0; i < 3; ++i) {
        const int made = mesh.point(at[i], n, corner[i].x + .5, corner[i].y + .5, .28 + .72 * std::min(1.0, corner[i].z / std::max(1e-9, high)));
        if (i == 0) first = made;
      }
      mesh.add(first, first + 1, first + 2);
    }
  }
  return mesh;
}

/** The bronze frame that holds it: a bar with six sides along each edge. */
inline Mesh frameShape(Shape shape, double size, double thick) {
  Mesh mesh;
  const double wide = size * .022;
  for (const Outline& line : borders(shape)) {
    for (std::size_t i = 0; i < line.size(); ++i) {
      const auto& [y0, z0] = line[i];
      const auto& [y1, z1] = line[(i + 1) % line.size()];
      Vec from = {0, y0 * size, z0 * size}, to = {0, y1 * size, z1 * size};
      const Vec way = unit(to - from), across = cross(way, {1, 0, 0});
      from = from - way * (wide * .5);
      to = to + way * (wide * .5);
      for (int k = 0; k < 6; ++k) {
        const double a = Tau * k / 6, b = Tau * (k + 1) / 6;
        const auto edge = [&](double angle) { return across * (std::cos(angle) * wide) + Vec{std::sin(angle) * (thick * .25 + wide), 0, 0}; };
        const Vec n = edge((a + b) / 2);
        const int first = mesh.point(from + edge(a), n);
        mesh.point(from + edge(b), n);
        mesh.point(to + edge(b), n);
        mesh.point(to + edge(a), n);
        mesh.quad(first, first + 1, first + 2, first + 3);
      }
    }
  }
  return mesh;
}

/** A piece of a bolt of lightning, and how wide it is at both ends. All pieces of one bolt lie across the same two ways, so they join without a step. */
struct Stroke { Vec a, b; double wideA, wideB; Vec side, other; };

/** Lightning from the sky to a place: big kinks with small ones between them, wider the further it is from that place, where he is, and with branches that thin out. */
inline std::vector<Stroke> boltPath(Vec from, Vec to, double thick, unsigned seed, int branches = 5) {
  std::vector<Stroke> path;
  const auto chance = [&seed](double low, double high) {
    seed = seed * 1664525u + 1013904223u;
    return low + (high - low) * ((seed >> 8) & 0xffff) / 65535.0;
  };
  const bool branch = branches == 0;
  const Vec way = unit(to - from);
  const Vec side = unit(cross(way, std::fabs(way.z) < .9 ? Vec{0, 0, 1} : Vec{1, 0, 0})), other = cross(way, side);
  const double reach = away(from, to);
  const int kinks = std::max(2, static_cast<int>(reach / 17)), fine = 4;
  const auto wide = [&](Vec p) { return branch ? thick * (1.05 - away(from, p) / reach) : thick * (1 + away(p, to) / 45); };
  const auto loose = [&](double far) { return side * chance(-far, far) + other * chance(-far, far); };
  Vec before = from, corner = from;
  for (int i = 1; i <= kinks; ++i) {
    const Vec next = i == kinks ? to : from + way * (reach * i / kinks) + loose(reach / kinks * .42);
    for (int k = 1; k <= fine; ++k) {
      const Vec on = k == fine ? next : corner + (next - corner) * (double(k) / fine) + loose(reach / kinks * .13);
      path.push_back({before, on, wide(before), wide(on), side, other});
      before = on;
    }
    if (branches > 0 && i < kinks && chance(0, 1) < .5) {
      const Vec off = unit(way + loose(1.1));
      for (const Stroke& one : boltPath(next, next + off * (reach * chance(.1, .28)), wide(next) * .55, seed, 0)) path.push_back(one);
      --branches;
    }
    corner = next;
  }
  return path;
}

/** Its strips, two across each other, so that it is as wide from every side. Soft ones are the glow around it: U from the middle to the edge. */
inline Mesh boltShape(const std::vector<Stroke>& path, double wider = 1, bool soft = false) {
  Mesh mesh;
  for (const Stroke& one : path) {
    for (const Vec& across : {one.side, one.other}) {
      const Vec n = unit(cross(one.b - one.a, across)), atA = across * (one.wideA * wider / 2), atB = across * (one.wideB * wider / 2);
      const auto strip = [&](double left, double right, double uLeft, double uRight) {
        const int first = mesh.point(one.a + atA * left, n, uLeft, 0);
        mesh.point(one.a + atA * right, n, uRight, 0);
        mesh.point(one.b + atB * right, n, uRight, 1);
        mesh.point(one.b + atB * left, n, uLeft, 1);
        mesh.quad(first, first + 1, first + 2, first + 3);
      };
      if (soft) { strip(-1, 0, 1, 0); strip(0, 1, 0, 1); }
      else strip(-1, 1, 0, 1);
    }
  }
  return mesh;
}

}  // namespace zquest
