// Cutting buildings apart. Plain C++, no Unreal: tested by Tests/run.sh.
//
// Units are metres, east-north-up, right-handed, relative to the building.
// A triangle's outside is the side from which a, b, c run counter-clockwise.
//
// A building is its outer skin. Waking one adds an inner lining and floors, so
// that a hole shows a dark room. A hit scatters points around itself; the space
// nearest each point is one chunk, which gives a jagged hole. Wall pieces get
// their thickness when they come loose, and the hole gets a broken rim.
#pragma once
#include <array>
#include <cstdint>
#include <unordered_set>
#include <vector>

namespace zbreak
{
struct V3
{
	float x = 0, y = 0, z = 0;
};
inline V3 operator+(V3 a, V3 b) { return {a.x + b.x, a.y + b.y, a.z + b.z}; }
inline V3 operator-(V3 a, V3 b) { return {a.x - b.x, a.y - b.y, a.z - b.z}; }
inline V3 operator*(V3 a, float s) { return {a.x * s, a.y * s, a.z * s}; }
inline float dot(V3 a, V3 b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
inline V3 cross(V3 a, V3 b) { return {a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x}; }
float length(V3 a);
V3 unit(V3 a, V3 fallback = {0, 0, 1});

// The same seed gives the same holes on every machine, so damage can be replayed.
struct Dice
{
	uint64_t s;
	explicit Dice(uint64_t seed) : s(seed) {}
	uint64_t next();
	float in(float lo, float hi);
};

enum class Role : uint8_t
{
	Wall,       // carries load, has thickness
	Roof,       // has thickness
	Foundation, // carries load, has thickness
	Detail,     // trim, gutters, reveals: goes with whatever it sits on
	Glass,      // shatters
	Floor,      // top of a floor slab, has thickness
	FloorUnder, // its ceiling side
	Lining,     // inside of walls and roofs
	Rim,        // broken edges
	Grit,       // the mound that a collapse leaves
	Debris      // splinters, bricks, scraps: too small to stand on
};

struct Section
{
	Role role = Role::Wall;
	float thickness = 0.2f; // metres
	float density = 700;    // kilograms per cubic metre, hollow parts included
	bool painted = true;    // its vertex colours are colours, and nothing else
};

struct Vertex
{
	V3 p, n;
	float u = 0, v = 0;
	float s = 0, t = 0; // a second set
	std::array<float, 4> c{{1, 1, 1, 1}};
};

struct Tri
{
	Vertex a, b, c;
	uint16_t section = 0;
};
using Soup = std::vector<Tri>;

struct Loop
{
	std::vector<std::array<float, 2>> at; // east, north
};

// How the ground lies around a building: heights on a grid, metres. Empty: flat, at its base.
struct Land
{
	float x = 0, y = 0, step = 1;
	int nx = 0, ny = 0;
	std::vector<float> z;
	float at(float px, float py, float otherwise) const;
};

// What the city hands over for one building.
struct Shape
{
	Soup skin;
	std::vector<Section> sections;
	std::vector<Loop> footprint; // first the outline, then its holes; may be empty
	float base = 0;              // ground, metres
	float eave = 0;              // where the walls end
	float storey = 3;
	Land land;
};

struct Hit
{
	V3 at;
	V3 normal;
	float radius = 1;
	uint32_t seed = 1;
	bool glassOnly = false; // a shock wave: windows go, walls stay
};

struct Chunk
{
	Soup mesh;             // in its own frame, around its centre
	V3 centre;
	V3 axis[3];            // its own frame; the first looks out of the wall
	V3 half;               // half its box, in that frame: a wall piece is a flat box
	float mass = 0;        // kilograms
	bool fell = false;     // lost its support, rather than being hit
};

struct Shard
{
	V3 at, normal;
	float area = 0;
};

struct Result
{
	std::vector<Chunk> chunks;
	std::vector<Shard> shards;
	bool collapsed = false;
	float fellFrom = 0; // height at which it gave way
	bool any() const { return !chunks.empty() || !shards.empty(); }
};

struct Block
{
	Soup soup;
	V3 lo, hi;
	bool dirty = true; // must be drawn again
	bool solid = true; // support below must be measured again
	bool heap = false; // rubble that lies there: carries nothing, needs no support
	bool spilt = false; // such rubble under a hole, not the mound of a fallen storey
	std::vector<std::array<float, 3>> slices; // per storey: wall length, and its moments
	std::vector<uint64_t> cells;
};

// How high a building is at each spot, on a grid that lies along its longest side. Towers get narrower towards the top.
struct Tops
{
	float ox = 0, oy = 0, dx = 1, dy = 0, step = 1;
	int nx = 0, ny = 0;
	std::vector<float> high; // of the roof there; far below where there is none
	std::vector<uint8_t> in; // within the outline
	V3 middle(int i, int j) const { const float u = (float(i) + 0.5f) * step, v = (float(j) + 0.5f) * step; return corner(u, v); }
	V3 corner(float u, float v) const { return {ox + u * dx - v * dy, oy + u * dy + v * dx, 0}; }
	bool any() const { return nx > 0; }
	// Whether the building goes on above this height, and how far each spot is from where it doesn't.
	bool narrower(float z) const;
	std::vector<float> depth(float z) const;
};

class Building
{
public:
	explicit Building(const Shape& shape);

	Result strike(const Hit& hit);

	const std::vector<Section>& sections() const { return parts; }
	std::vector<Block>& blocks() { return pieces; }
	const std::vector<Block>& blocks() const { return pieces; }
	uint16_t rimSection() const { return rim; }
	uint16_t liningSection() const { return lining; }
	static constexpr int Own = 7; // sections it adds after the building's
	uint16_t debrisSection() const { return debris; }
	uint16_t floorSection() const { return floorTop; }
	size_t triangles() const;
	int storeys() const { return int(whole.size()); }
	float standing(int storey) const; // share of the wall that is left, 0 to 1
	int strikes() const { return struck; }

	static constexpr float Partition = 0.12f; // how thick a wall between rooms is
	static constexpr int MaxStrikes = 64;
	static constexpr size_t MaxTriangles = 200000;

private:
	struct Sites
	{
		std::vector<V3> at;
		int inner = 0; // the first ones come loose, the others stay
	};
	void addLining(Soup& soup) const;
	void findTops(const Soup& soup, const std::vector<Loop>& loops);
	void addFloors(Soup& soup, const std::vector<Loop>& loops) const;
	void addRooms(Soup& soup) const;
	void measure(Block& block) const;
	void refresh();
	void fracture(const Sites& sites, V3 middle, float reach, Result& out, bool fell);
	void shatter(V3 at, float reach, Result& out);
	bool giveWay(Result& out, uint32_t seed);
	std::array<float, 3> broken(const Section& section) const; // the colour of its breaks
	void fringe(V3 a, V3 b, V3 deep, V3 out, float density, Dice& dice, Soup& to) const;
	void pileUp(const Result& out, size_t first, float ground, float fallen, bool inside, uint32_t seed);
	void dropLoose(Result& out, uint32_t seed);
	void cutThrough(V3 a, V3 b, V3 deep, V3 out, const Section& section, Soup& to) const;
	void teeth(const struct Poly& poly, size_t edge, V3 out, float step, Dice& dice, Soup& to) const;
	void bones(const std::vector<struct Raw>& raws, Dice& dice);
	void spill(V3 middle, float wide, float amount, bool inside, uint32_t seed);
	void studs(const struct Raw& raw, bool plastered, Dice& d, Soup& to) const;
	std::vector<Chunk> finish(std::vector<struct Raw>& raws, bool fell) const;
	uint64_t cellOf(V3 p) const;

	std::vector<Section> parts;
	std::vector<Block> pieces;
	std::vector<std::array<float, 2>> outline;
	Tops tops;
	size_t limit = MaxTriangles;
	std::vector<std::array<float, 3>> whole, left;
	uint16_t rim = 0, lining = 0, floorTop = 0, floorUnder = 0, grit = 0, debris = 0, inner = 0;
	float base = 0, eave = 0, storey = 3, cell = 0.6f;
	V3 lo, hi;
	int struck = 0;
	bool loaded = false;   // a heap of what stood above lies on it
	Land land;
	std::array<float, 3> wallTint{{0.6f, 0.55f, 0.5f}};
	bool masonry = false;
};

// Ear clipping with holes; indices into the points it returns.
bool triangulate(const std::vector<Loop>& loops, std::vector<std::array<float, 2>>& points, std::vector<int>& indices);
} // namespace zbreak
