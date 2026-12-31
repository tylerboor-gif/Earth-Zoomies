// What a laser does over time, and the small things it throws about.
// Plain C++, no Unreal. Metres and seconds.
#pragma once
#include "Break.h"
#include <list>
#include <unordered_map>

namespace zbeam
{
using zbreak::V3;

enum class Kind : uint8_t { Ground, Building, Car, Tree, Prop, Water };

struct Contact
{
	bool on = false;
	uint64_t key = 0;
	Kind kind = Kind::Ground;
	V3 at, normal;
	float distance = 0;
};

enum class What : uint8_t
{
	Scorch,  // a burnt mark
	Burst,   // cut a hole
	Ignite,  // a tree catches fire
	Topple,  // it falls
	Explode, // a car goes up
	Shove,   // a loose thing is pushed
	Crater,  // earth flies up
	Steam
};

struct Event
{
	What what;
	Contact where;
	float size = 1;
};

// How wide the beam bites: more from afar, or nobody would see it.
float bite(float distance);

class Brain
{
public:
	// At most one bite a step, so a slow frame can't ask for ten.
	void step(float dt, const Contact& contact, std::vector<Event>& out);
	void reset();

private:
	struct Hot { uint64_t key; float heat; int stage; };
	std::vector<Hot> hot;
	float bank = 0, puff = 0;
	bool marked = false;
	Contact last;
};

// A tree or pole going over: starts slowly, bounces once or twice, lies still.
struct Topple
{
	float height = 10, angle = 0.03f, speed = 0.12f;
	bool down = false;
	void step(float dt);
};

enum class Bit : uint8_t { Spark, Grit, Glass, Smoke, Flame, Steam, Dust, Blast, Column, Billow, Ember };
inline bool soft(Bit bit) { return bit >= Bit::Smoke && bit != Bit::Ember; } // a cloud, not a thing

struct Mote
{
	V3 at, speed;
	float age = 0, life = 1, // below zero: has yet to begin
		 size = 0.05f, floor = -1e9f;
	float grow = 1;  // clouds: how many times as wide at the end
	float trail = -1; // metres since it last left a bit of smoke behind; below zero: it leaves none
	float turn = 0; // clouds: how their picture is turned, and which one of a loop comes first
	Bit bit = Bit::Spark;
};

// Sparks, grit, smoke. A fixed number of places; the oldest makes room.
class Motes
{
public:
	explicit Motes(size_t most = 700) : limit(most) {}
	void add(const Mote& mote);
	void burst(Bit bit, int count, V3 at, V3 along, float force, float floor, zbreak::Dice& dice, float scale = 1);
	// A car goes up: several fireballs in one, burning bits that trail smoke, a ring of dust, a dark cloud that climbs.
	void explode(V3 at, float floor, zbreak::Dice& dice, float scale = 1);
	void step(float dt);
	void shift(V3 by);
	const std::vector<Mote>& all() const { return list; }
	size_t limit;
	V3 wind{1.9f, 0.7f, 0};

private:
	std::vector<Mote> list;
	size_t next = 0;
};

// Remembers what was hit until the game is closed. The least recently hit is forgotten first.
class Book
{
public:
	struct Entry
	{
		Kind kind = Kind::Building;
		std::vector<zbreak::Hit> hits; // relative to the building
	};
	explicit Book(size_t most = 400) : limit(most) {}
	Entry& open(uint64_t key, Kind kind);
	const Entry* find(uint64_t key) const;
	void forget(uint64_t key);
	void clear();
	size_t size() const { return at.size(); }
	size_t limit;

private:
	std::list<std::pair<uint64_t, Entry>> order; // newest first
	std::unordered_map<uint64_t, std::list<std::pair<uint64_t, Entry>>::iterator> at;
};
} // namespace zbeam
