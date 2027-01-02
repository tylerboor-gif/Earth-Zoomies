// Writes the quest's things as JSON for look.mjs, laid out as QuestThings.cpp does it. Usage: look <signs lit> [bolt|rings|tail ...]
#include <cstdio>
#include <cstdlib>
#include <cstring>

#include "../Source/ZoomiesQuest/Core/QuestPlay.h"
#include "../Source/ZoomiesQuest/Core/QuestShapes.h"

using namespace zquest;

static bool first = true;

static void part(const char* material, const Mesh& m, Color c, double strength, Vec at, Vec size, double yaw = 0, bool turns = false) {
  std::printf("%s{\"material\":\"%s\",\"color\":[%g,%g,%g],\"strength\":%g,\"at\":[%g,%g,%g],\"size\":[%g,%g,%g],\"yaw\":%g,\"turns\":%d,\"points\":[",
    first ? "[" : ",\n", material, c.r, c.g, c.b, strength, at.x, at.y, at.z, size.x, size.y, size.z, yaw, turns);
  first = false;
  const auto list = [&](auto each) { for (std::size_t i = 0; i < m.at.size(); ++i) { if (i) std::printf(","); each(i); } };
  list([&](std::size_t i) { std::printf("%.4g,%.4g,%.4g", m.at[i].x, m.at[i].y, m.at[i].z); });
  std::printf("],\"normals\":[");
  list([&](std::size_t i) { std::printf("%.3f,%.3f,%.3f", m.normal[i].x, m.normal[i].y, m.normal[i].z); });
  std::printf("],\"uv\":[");
  list([&](std::size_t i) { std::printf("%.4f,%.4f", m.u[i], m.v[i]); });
  std::printf("],\"shade\":[");
  list([&](std::size_t i) { std::printf("%.2f", m.shade[i]); });
  std::printf("],\"corners\":[");
  for (std::size_t i = 0; i < m.corners.size(); ++i) std::printf("%s%d", i ? "," : "", m.corners[i]);
  std::printf("]}");
}

int main(int count, char** words) {
  const int lit = count > 1 ? std::atoi(words[1]) : 0;
  const Quest& quest = allQuests()[0];
  const Color bronze = {.72f, .42f, .16f}, gold = {1.f, .46f, .05f};
  for (int i = 0; i < static_cast<int>(quest.signs.size()); ++i) {
    const Sign& s = quest.signs[i];
    const bool on = i < lit;
    const double bowl = bowlOf(s);
    part("Metal", bowlShape(), bronze, 0, s.foot, {bowl, bowl, bowl});
    part("Stone", signShape(s.shape, s.size, s.size * .16), s.color, on ? 3 : .5, middleOf(s), {1, 1, 1}, 0, true);
    part("Metal", frameShape(s.shape, s.size, s.size * .16), bronze, on ? .5 : .04, middleOf(s), {1, 1, 1}, 0, true);
    if (on) part("Fire", flameShape(), s.color, 1.6, s.foot + Vec{0, 0, 2.3 * bowl}, Vec{.34, .34, .42} * s.size);
    if (on) part("Glow", discShape(s.size * 1.1), s.color, 1.5, middleOf(s), {1, 1, 1}, 0, true);
    part("Shaft", shaftShape(s.size * .7, 240), s.color, on ? 1 : .4, s.foot, {1, 1, 1});
  }
  const bool open = lit >= static_cast<int>(quest.signs.size());
  const Color fire[3] = {{1.f, .13f, .005f}, {1.f, .32f, .02f}, {1.f, .6f, .12f}};
  for (int i = 0; i < 3; ++i) {
    const double size = FlameSizes[i];
    part("Fire", flameShape(.62), fire[i], open ? 1.7 : 1.1, quest.prize + Vec{0, 0, -2.6 + i * .2}, {size, size, size});
  }
  part("Light", ballShape(.55), {1.f, .8f, .45f}, 2.5, quest.prize + Vec{0, 0, -1.4}, {1, 1, 1});
  part("Glow", discShape(13), fire[1], open ? 1 : .6, quest.prize, {1, 1, 1}, 0, true);
  part("Shaft", shaftShape(7, 320), fire[1], open ? 1.2 : .6, quest.prize, {1, 1, 1});
  for (int i = lit; i < 4; ++i) part("Metal", ringShape(6.7 - i * .75, .2, 64, 8), bronze, .12, quest.prize, {1, 1, 1}, 40 + i * 47);
  for (int i = 2; i < count; ++i) {
    if (!std::strcmp(words[i], "tail")) {
      Mesh tail;
      for (int strip = 0; strip < 2; ++strip) for (int k = 0; k < 28; ++k) {
        const double share = k / 27., wide = .55 * (.55 + 1.3 * share);
        const Vec side = strip ? Vec{0, 0, wide} : Vec{0, wide, 0}, up = strip ? Vec{0, 1, 0} : Vec{0, 0, 1}, along = {-share * 60, 0, 0};
        const int f = tail.point(along - side, up, 0, share, (1 - share) * (1 - share));
        tail.point(along + side, up, 1, share, (1 - share) * (1 - share));
        if (k) tail.quad(f - 2, f - 1, f + 1, f);
      }
      part("Tail", tail, {1.f, .42f, .08f}, 3, {30, 80, 70}, {1, 1, 1});
    }
    if (!std::strcmp(words[i], "bolt")) part("Light", boltShape(boltPath({60, -40, 420}, {}, .4, 5)), {.75f, .82f, 1.f}, 12, {-40, -190, 20}, {1, 1, 1});
    if (!std::strcmp(words[i], "rings")) for (int k = 0; k < 3; ++k) {
      const double size = k == 2 ? 3 : 1.6;
      part("Light", ringShape(10, .55), gold, k == 0 ? 2 : .9, {300. + k * 260, 300. + k * 20, 200. + k * 25}, {size, size, size});
      part("Veil", discShape(10), gold, k == 0 ? .7 : .25, {300. + k * 260, 300. + k * 20, 200. + k * 25}, {size, size, size});
    }
  }
  std::printf("]\n");
}
