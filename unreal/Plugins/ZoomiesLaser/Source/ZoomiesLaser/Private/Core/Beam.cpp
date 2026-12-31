#include "Beam.h"
#include <algorithm>
#include <cmath>

namespace zbeam
{
using namespace zbreak;

float bite(float distance) { return std::clamp(0.9f + distance * 0.005f, 0.9f, 3.0f); }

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
		}
		if (cloud)
		{
			m.speed = m.speed * (bit == Bit::Dust ? 1 : bit == Bit::Blast ? 0.05f : 0.3f);
			m.size *= scale;
		}
		add(m);
	}
}

void Motes::step(float dt)
{
	dt = std::clamp(dt, 0.0f, 0.1f);
	for (Mote& m : list)
	{
		m.age += dt;
		const bool cloud = soft(m.bit);
		const float drag = std::exp(-(cloud ? 1.6f : 0.3f) * dt);
		m.speed = m.speed * drag;
		float lift = -9.81f;
		switch (m.bit)
		{
		case Bit::Smoke: lift = 1.8f; break;
		case Bit::Flame: lift = 1.2f; break;
		case Bit::Steam: lift = 2.5f; break;
		case Bit::Dust: lift = 0.12f; break;
		case Bit::Blast: lift = 1; break;
		default: break;
		}
		m.speed.z += lift * dt;
		m.at = m.at + m.speed * dt;
		// Dust rolls along the ground instead of into it.
		const float least = m.floor + (m.bit == Bit::Dust ? m.size * 0.22f : 0);
		if (m.at.z < least && (!cloud || m.bit == Bit::Dust))
		{
			m.at.z = least;
			m.speed = cloud ? V3{m.speed.x, m.speed.y, 0} : V3{m.speed.x * 0.6f, m.speed.y * 0.6f, std::fabs(m.speed.z) * 0.3f};
		}
	}
	list.erase(std::remove_if(list.begin(), list.end(), [](const Mote& m) { return m.age >= m.life; }), list.end());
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
