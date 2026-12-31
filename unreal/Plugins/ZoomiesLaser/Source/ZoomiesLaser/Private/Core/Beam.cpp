#include "Beam.h"
#include <algorithm>
#include <cmath>

namespace zbeam
{
using namespace zbreak;

float bite(float distance) { return std::clamp(0.9f + distance * 0.006f, 0.9f, 4.2f); }

void Brain::reset()
{
	hot.clear();
	bank = puff = 0;
	marked = false;
	last = {};
}

void Brain::step(float dt, const Contact& c, std::vector<Event>& out)
{
	dt = std::clamp(dt, 0.0f, 0.1f);
	for (Hot& h : hot)
		if (!c.on || h.key != c.key) h.heat -= dt * 0.4f;
	hot.erase(std::remove_if(hot.begin(), hot.end(), [](const Hot& h) { return h.heat <= 0; }), hot.end());
	if (!c.on)
	{
		bank = puff = 0;
		marked = false;
		last = {};
		return;
	}
	const float size = bite(c.distance);
	if (c.kind != Kind::Water && (!marked || last.key != c.key || length(c.at - last.at) > size * 0.35f))
	{
		out.push_back({What::Scorch, c, size});
		marked = true;
		last = c;
	}
	switch (c.kind)
	{
	case Kind::Building:
		// The first bite comes sooner, so that it feels like a hit.
		if (bank == 0) bank = 0.12f;
		bank += dt;
		if (bank >= 0.24f) { bank = 0.0001f; out.push_back({What::Burst, c, size}); }
		return;
	case Kind::Car:
	case Kind::Tree:
	{
		bank = 0;
		auto h = std::find_if(hot.begin(), hot.end(), [&](const Hot& x) { return x.key == c.key; });
		if (h == hot.end())
		{
			if (hot.size() >= 32) hot.erase(hot.begin());
			hot.push_back({c.key, 0, 0});
			h = hot.end() - 1;
		}
		h->heat += dt;
		if (c.kind == Kind::Car && h->stage == 0 && h->heat >= 0.45f) { h->stage = 1; out.push_back({What::Explode, c, size}); }
		if (c.kind == Kind::Tree && h->stage == 0 && h->heat >= 0.12f) { h->stage = 1; out.push_back({What::Ignite, c, size}); }
		else if (c.kind == Kind::Tree && h->stage == 1 && h->heat >= 0.6f) { h->stage = 2; out.push_back({What::Topple, c, size}); }
		return;
	}
	case Kind::Water:
	case Kind::Ground:
	case Kind::Prop:
		bank = 0;
		puff += dt;
		if (puff < (c.kind == Kind::Water ? 0.07f : 0.2f)) return;
		puff = 0;
		out.push_back({c.kind == Kind::Water ? What::Steam : c.kind == Kind::Prop ? What::Shove : What::Crater, c, size});
		return;
	}
}

void Topple::step(float dt)
{
	if (down) return;
	// Small steps: the end of the fall is quick.
	for (int n = std::clamp(int(std::ceil(dt / 0.008f)), 1, 30), i = 0; i < n && !down; i++)
	{
		const float d = std::min(dt, 0.24f) / float(n);
		speed += 1.5f * 9.81f / std::max(1.0f, height) * std::sin(angle) * d;
		angle += speed * d;
		if (angle >= 1.5f)
		{
			angle = 1.5f;
			speed *= -0.22f;
			if (std::fabs(speed) < 0.12f) { speed = 0; down = true; }
		}
	}
}

void Motes::add(const Mote& m)
{
	if (list.size() < limit) { list.push_back(m); return; }
	if (list.empty()) return;
	next = (next + 1) % list.size();
	list[next] = m;
}

void Motes::burst(Bit bit, int count, V3 at, V3 along, float force, float floor, Dice& d, float scale)
{
	const bool cloud = soft(bit);
	for (int i = 0; i < count; i++)
	{
		Mote m;
		m.bit = bit;
		m.floor = floor;
		const V3 any = unit({d.in(-1, 1), d.in(-1, 1), d.in(-1, 1)});
		m.at = at + any * (cloud ? 0.35f * scale : 0.1f);
		m.speed = (along + any * (cloud ? 0.5f : 0.8f)) * (force * d.in(0.3f, 1));
		m.turn = d.in(-3.14159f, 3.14159f);
		switch (bit)
		{
		case Bit::Spark: m.life = d.in(0.3f, 1); m.size = d.in(0.015f, 0.03f); break;
		case Bit::Grit:
		case Bit::Glass: m.life = d.in(1.5f, 3); m.size = d.in(0.03f, 0.1f); break;
		// Clouds: the width of the whole picture, which they fill only at the end.
		case Bit::Smoke: m.life = d.in(2.5f, 4.5f); m.size = d.in(2, 3.4f); break;
		case Bit::Steam: m.life = d.in(1.4f, 2.6f); m.size = d.in(2, 3.6f); break;
		case Bit::Flame: m.life = d.in(0.8f, 1.4f); m.size = d.in(2, 3); break;
		case Bit::Dust: m.life = d.in(4.5f, 9); m.size = d.in(3.6f, 6.4f); break;
		case Bit::Blast: m.life = d.in(2.2f, 2.8f); m.size = d.in(9, 11); break;
		case Bit::Column: m.life = d.in(9, 14); m.size = d.in(2.2f, 3.2f); m.grow = d.in(3.2f, 4.6f); break;
		case Bit::Billow: m.life = d.in(9, 17); m.size = d.in(5, 8); m.grow = d.in(1.7f, 2.6f); break;
		case Bit::Ember: m.life = d.in(1.5f, 4.5f); m.size = d.in(0.012f, 0.03f); break;
		}
		if (cloud)
		{
			m.speed = m.speed * (bit == Bit::Dust || bit == Bit::Billow ? 1 : bit == Bit::Blast ? 0.05f : 0.3f);
			m.size *= scale;
		}
		add(m);
	}
}

void Motes::explode(V3 at, float floor, Dice& d, float scale)
{
	const V3 up{0, 0, 1};
	const auto one = [&](Bit bit, V3 from, V3 speed, float size, float life, float late) -> Mote {
		Mote m;
		m.bit = bit;
		m.at = from;
		m.speed = speed;
		m.size = size * scale;
		m.life = life;
		m.age = -late;
		m.floor = floor;
		m.turn = d.in(-3.14159f, 3.14159f);
		return m;
	};
	const auto dome = [&] { V3 v = unit({d.in(-1, 1), d.in(-1, 1), d.in(-0.1f, 1)}); return v; };
	add(one(Bit::Blast, at + up * (1.7f * scale), up * 2, d.in(7.5f, 9), d.in(2.1f, 2.6f), 0));
	for (int i = 0; i < 7; i++)
	{
		const V3 way = dome();
		add(one(Bit::Blast, at + way * (d.in(0.8f, 2.6f) * scale) + up * (0.9f * scale), way * d.in(1, 5), d.in(3, 6.2f), d.in(1.2f, 2.3f), d.in(0, 0.22f)));
	}
	for (int i = 0; i < 13; i++)
	{
		const V3 way = unit(dome() + up * 0.35f);
		Mote m = one(Bit::Grit, at + way, way * (d.in(9, 21) * std::sqrt(scale)), d.in(0.07f, 0.16f), d.in(1.6f, 3), 0);
		if (i < 7) m.trail = 0;
		add(m);
	}
	for (int i = 0; i < 11; i++)
	{
		Mote m = one(Bit::Column, at + V3{d.in(-1.6f, 1.6f), d.in(-1.6f, 1.6f), d.in(1.5f, 4)} * scale, up * d.in(4, 9), d.in(3, 4.6f), d.in(6, 12), d.in(0.25f, 1.5f));
		m.grow = d.in(2, 3.4f);
		add(m);
	}
	for (int i = 0; i < 16; i++)
	{
		const float a = (float(i) + d.in(0, 1)) * 0.3927f;
		const V3 way{std::cos(a), std::sin(a), 0.04f};
		Mote m = one(Bit::Dust, V3{at.x, at.y, std::max(floor, at.z - 2 * scale)} + way * (1.5f * scale), way * d.in(9, 17), d.in(2.6f, 4), d.in(2.5f, 5), 0);
		m.grow = 1.8f;
		add(m);
	}
	burst(Bit::Spark, 60, at, up, 24, floor, d, scale);
	burst(Bit::Ember, 40, at + up * scale, up, 9, floor, d, scale);
}

void Motes::step(float dt)
{
	dt = std::clamp(dt, 0.0f, 0.1f);
	std::vector<Mote> left;
	for (Mote& m : list)
	{
		m.age += dt;
		if (m.age < 0) continue;
		// A streak of smoke, close enough together at any speed and frame rate not to look like beads.
		if (m.trail >= 0 && m.age < m.life * 0.6f)
		{
			const float gap = 0.45f, went = length(m.speed) * dt, young = 1 - m.age / (m.life * 0.6f);
			for (m.trail += went; m.trail >= gap; m.trail -= gap)
			{
				Mote s;
				s.bit = Bit::Smoke;
				s.at = m.at - unit(m.speed) * std::min(m.trail - gap, went);
				s.speed = m.speed * 0.05f;
				s.life = 0.6f + 0.9f * young;
				s.size = 0.35f + 0.65f * young;
				s.grow = 1.8f;
				s.floor = m.floor;
				s.turn = s.at.x * 7 + s.at.z * 13;
				left.push_back(s);
			}
		}
		const bool cloud = soft(m.bit);
		const float drag = std::exp(-(cloud || m.bit == Bit::Ember ? 1.6f : 0.3f) * dt);
		m.speed = m.speed * drag;
		float lift = -9.81f;
		switch (m.bit)
		{
		case Bit::Smoke: lift = 1.8f; break;
		case Bit::Flame: lift = 1.2f; break;
		case Bit::Steam: lift = 2.5f; break;
		case Bit::Dust: lift = 0.12f; break;
		case Bit::Blast: lift = 1; break;
		case Bit::Column: lift = 4.2f - 1.8f * std::min(1.0f, m.age / m.life); break; // cools as it climbs
		case Bit::Billow: lift = 0.5f * (1 - 1.6f * m.age / m.life); break; // up, then it settles
		case Bit::Ember: lift = 2.6f * std::sin(m.age * 3 + m.turn * 5) + 1.9f; break;
		default: break;
		}
		if (cloud || m.bit == Bit::Ember)
		{
			const float carried = (1 - std::exp(-1.6f * dt)) * (m.bit == Bit::Dust || m.bit == Bit::Flame || m.bit == Bit::Blast ? 0.35f : 1.0f);
			m.speed.x += wind.x * carried;
			m.speed.y += wind.y * carried;
		}
		m.speed.z += lift * dt;
		m.at = m.at + m.speed * dt;
		// Dust rolls along the ground instead of into it.
		const float least = m.floor + (m.bit == Bit::Dust || m.bit == Bit::Billow ? m.size * 0.22f : 0);
		if (m.at.z < least && (!cloud || m.bit == Bit::Dust || m.bit == Bit::Billow))
		{
			m.at.z = least;
			m.speed = cloud ? V3{m.speed.x, m.speed.y, 0} : V3{m.speed.x * 0.6f, m.speed.y * 0.6f, std::fabs(m.speed.z) * 0.3f};
		}
	}
	list.erase(std::remove_if(list.begin(), list.end(), [](const Mote& m) { return m.age >= m.life; }), list.end());
	for (const Mote& m : left) add(m);
}

void Motes::shift(V3 by)
{
	for (Mote& m : list) { m.at = m.at + by; m.floor += by.z; }
}

Book::Entry& Book::open(uint64_t key, Kind kind)
{
	auto f = at.find(key);
	if (f != at.end()) order.splice(order.begin(), order, f->second);
	else
	{
		order.push_front({key, Entry{}});
		order.front().second.kind = kind;
		at[key] = order.begin();
		while (at.size() > limit)
		{
			at.erase(order.back().first);
			order.pop_back();
		}
	}
	return order.front().second;
}
const Book::Entry* Book::find(uint64_t key) const
{
	auto f = at.find(key);
	return f == at.end() ? nullptr : &f->second->second;
}
void Book::forget(uint64_t key)
{
	auto f = at.find(key);
	if (f == at.end()) return;
	order.erase(f->second);
	at.erase(f);
}
void Book::clear()
{
	order.clear();
	at.clear();
}
} // namespace zbeam
