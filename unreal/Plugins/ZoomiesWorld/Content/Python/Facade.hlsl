// Fronts of city buildings, after src/city/facade-shaders.js. The wall is one flat piece. Every opening in it is worked out as a real
// hole: the line of sight runs into it, meets its side, its frame, its glass or the room behind, and the sun casts the edge's shadow into it.
// Everything lies in the wall's own space: x along it, y up, z out to the street, in metres. Every number has an f, or Metal stops.
// UV: bays across, storeys up, and the ground floor from -1 to 0. More: whole numbers, packed by facadeNumbers() in place/skin.js.
struct FZoomiesFront
{
	// How much of a pixel a bar covers. Bars narrower than a pixel leave their average, so far towers keep their tone and don't shimmer.
	float Bar(float Offset, float Reach, float Pixel, float Period)
	{
		float Sharp = saturate((Reach - abs(Offset)) / Pixel + 0.5f);
		return lerp(Sharp, saturate(2.0f * Reach / Period), smoothstep(0.20f, 0.60f, Pixel / Period));
	}
	float One(float Offset, float Reach, float Pixel) { return saturate((Reach - abs(Offset)) / Pixel + 0.5f) * min(1.0f, 2.0f * Reach / Pixel); }
	float Dice(float2 P) { return frac(sin(dot(P, float2(41.31f, 289.17f))) * 7351.317f); }
	float Cloud(float2 P)
	{
		float2 C = floor(P), F = frac(P);
		F = F * F * (3.0f - 2.0f * F);
		return lerp(lerp(Dice(C), Dice(C + float2(1.0f, 0.0f)), F.x), lerp(Dice(C + float2(0.0f, 1.0f)), Dice(C + float2(1.0f, 1.0f)), F.x), F.y);
	}
	float3 Linear(float3 C) { return pow(max(C, 0.0f), 2.2f); }

	// A room behind the glass: walls, floor, a ceiling with lamps, shelves or cabinets along the back. At is on the pane, Ray points in.
	float3 Room(float2 At, float3 Ray, float2 Low, float2 High, float Deep, float Id, float Shop)
	{
		float3 Way = float3(Ray.xy, max(Ray.z, 0.02f)) + 0.0001f;
		float3 End = float3(Way.x > 0.0f ? High.x : Low.x, Way.y > 0.0f ? High.y : Low.y, Deep);
		float3 Reach = (End - float3(At, 0.0f)) / Way;
		float T = min(Reach.x, min(Reach.y, Reach.z));
		float3 Hit = float3(At, 0.0f) + Way * T;
		float3 Paint = lerp(float3(0.30f, 0.28f, 0.25f), float3(0.42f, 0.36f, 0.27f), Id);
		float Fall = lerp(1.0f, 0.30f, saturate(Hit.z / Deep));
		if (Reach.y <= T)
		{
			if (Way.y < 0.0f) return Paint * 0.30f * Fall;
			float2 Lamp = abs(frac(float2(Hit.x / 1.7f, Hit.z / 1.9f)) - 0.5f);
			return Paint * 0.5f + float3(1.0f, 0.90f, 0.72f) * smoothstep(0.20f, 0.14f, Lamp.x) * smoothstep(0.34f, 0.28f, Lamp.y) * lerp(0.35f, 1.3f, Shop);
		}
		if (Reach.z <= T)
		{
			float2 Thing = float2(Hit.x / lerp(0.62f, 0.17f, Shop), (Hit.y - Low.y) / lerp(0.48f, 0.38f, Shop)), In = frac(Thing);
			float Tone = Dice(floor(Thing) + Id * 17.0f), Shelf = step(Hit.y - Low.y, lerp(1.1f, 2.3f, Shop)), Board = Shelf * step(In.y, 0.09f);
			float Filled = Shelf * step(0.14f, Tone) * step(In.y, 0.42f + 0.5f * frac(Tone * 7.0f)) * step(0.05f, In.x) * step(In.x, 0.70f + 0.28f * frac(Tone * 13.0f));
			float3 Goods = lerp(lerp(float3(0.24f, 0.19f, 0.14f), float3(0.56f, 0.51f, 0.43f), frac(Tone * 5.0f)), lerp(float3(0.38f, 0.15f, 0.11f), float3(0.13f, 0.22f, 0.28f), step(0.5f, frac(Tone * 23.0f))), step(0.72f, frac(Tone * 11.0f)));
			return lerp(lerp(Paint * lerp(0.5f, 0.26f, Shop), Goods * 0.62f, Filled), Paint * 0.75f, Board) * lerp(0.55f, 1.0f, Shop);
		}
		return Paint * 0.5f * Fall;
	}
};
FZoomiesFront Z;
// Fired clay and house paint are earth colours, quieter outdoors than their names suggest.
float3 Named = Tint;
Tint = lerp(dot(Named, float3(0.3f, 0.59f, 0.11f)) * float3(1.0f, 1.0f, 1.0f), Named, 0.90f);

float PackX = floor(More.x + 0.5f), PackY = floor(More.y + 0.5f);
float Bay = max(fmod(PackX, 1024.0f) * 0.01f, 0.5f), High = max(floor(PackX / 1024.0f) * 0.01f, 1.5f);
float Family = fmod(PackY, 16.0f), Role = fmod(floor(PackY / 16.0f), 4.0f);
bool Shops = fmod(floor(PackY / 64.0f), 2.0f) > 0.5f, Attic = fmod(floor(PackY / 128.0f), 2.0f) > 0.5f;
float Variant = fmod(floor(PackY / 256.0f), 16.0f), Vary = Variant / 15.0f, Floors = floor(PackY / 4096.0f), Seed = (floor(Kinds * 255.0f + 0.5f) + 0.3f) / 255.6f;
bool Ground = UV.y < 0.0f, Crown = UV.y >= Floors && !Ground;
float2 Size = float2(Bay, High), Spot = UV * Size;
float2 DX = ddx(UV) * Size, DY = ddy(UV) * Size;
float2 Pixel = clamp((abs(DX) + abs(DY)) * 0.9f, 0.003f, 40.0f);
float Fine = max(Pixel.x, Pixel.y), Range = Away * 0.01f;

// Line of sight and sun, as steps along the wall for each metre into it.
float3 Eye = normalize(Look);
float Into = max(Eye.z, 0.07f);
float2 Sight = -Eye.xy / Into;
Sight *= min(1.0f, 7.0f / max(length(Sight), 0.001f));
float Facing = Sunward.z;
float2 Slant = -Sunward.xy / max(Facing, 0.05f);

float Column = floor(UV.x), Level = floor(UV.y);
float2 P = float2((frac(UV.x) - 0.5f) * Bay, (frac(UV.y) - 0.5f) * High);
// How the front is built. Skin: 0 brick, 1 stone in blocks, 2 concrete or render, 3 metal, 4 slate, 5 tiles.
float3 Base = Tint, Trim = lerp(Tint, float3(0.80f, 0.77f, 0.70f), 0.55f), Frame = float3(0.17f, 0.17f, 0.16f), Spandrel = Tint * 0.5f, Coat = float3(1.0f, 1.0f, 1.0f);
float2 Hole = float2(0.55f, 0.85f);
float Lift = 0.0f, Deep = 0.20f, Infill = 0.0f, Coated = 0.06f, Skin = 0.0f, Bars = 0.0f;
bool Rail = false, Leaf = false, Tall = false, Wide = false;
if (Family < 0.5f)
{
	Hole = float2(min(0.58f + 0.18f * Vary, Bay * 0.5f - 0.3f), min(0.92f, High * 0.5f - 0.45f));
	Frame = Vary < 0.4f ? float3(0.12f, 0.13f, 0.13f) : Vary < 0.7f ? float3(0.70f, 0.69f, 0.65f) : float3(0.20f, 0.25f, 0.22f);
	Bars = 1.0f;
}
else if (Family < 1.5f)
{
	Skin = Vary < 0.35f ? 0.0f : 1.0f;
	Hole = float2(Bay * 0.5f - 0.38f, High * 0.5f - 0.52f);
	Lift = 0.06f; Deep = 0.38f; Bars = 2.0f; Coated = 0.13f; Coat = float3(0.84f, 0.92f, 1.0f);
}
else if (Family < 2.5f)
{
	Skin = 1.0f; Tall = true; Deep = 0.45f; Infill = 0.34f; Bars = 3.0f; Coated = 0.17f; Coat = float3(0.80f, 0.90f, 1.0f);
	Hole = float2(Bay * 0.5f - 0.42f, 900.0f);
	Spandrel = lerp(Tint * 0.52f, float3(0.20f, 0.21f, 0.20f), Vary);
}
else if (Family < 3.5f)
{
	Skin = 2.0f; Wide = true; Lift = 0.1f; Deep = 0.28f; Coated = 0.28f;
	Hole = float2(900.0f, High * (0.24f + 0.06f * Vary));
	Frame = float3(0.18f, 0.19f, 0.20f); Coat = float3(0.72f, 0.84f, 0.90f);
}
else if (Family < 4.5f)
{
	Skin = 3.0f; Tall = true; Deep = 0.09f; Infill = 0.26f; Coated = 0.50f;
	Hole = float2(Bay * 0.5f - 0.035f, 900.0f);
	Coat = saturate(Tint * 1.6f); Spandrel = Tint * 0.55f;
	Frame = Vary < 0.4f ? float3(0.50f, 0.53f, 0.55f) : float3(0.13f, 0.14f, 0.15f);
}
else if (Family < 5.5f)
{
	Skin = 3.0f; Tall = true; Deep = 0.22f; Infill = 0.30f; Coated = 0.36f;
	Hole = float2(Bay * 0.5f - 0.07f, 900.0f);
	Spandrel = Tint * 0.9f; Frame = Tint * 1.1f;
	Coat = Vary < 0.25f ? float3(0.86f, 0.74f, 0.58f) : float3(0.62f, 0.74f, 0.84f);
}
else if (Family < 6.5f)
{
	Skin = 2.0f; Deep = 0.62f; Coated = 0.20f; Coat = float3(0.80f, 0.90f, 1.0f);
	Hole = float2(Bay * 0.5f - 0.26f, High * 0.5f - 0.34f);
}
else if (Family < 7.5f)
{
	Skin = 2.0f; Deep = 1.35f; Coated = 0.10f; Rail = true; Bars = 4.0f;
	Hole = float2(Bay * 0.5f - 0.11f, High * 0.5f - 0.12f);
	Frame = float3(0.30f, 0.31f, 0.31f);
}
else if (Family < 8.5f)
{
	Skin = 1.0f; Lift = -0.12f; Deep = 0.30f; Rail = true; Bars = 5.0f;
	Hole = float2(min(0.62f, Bay * 0.5f - 0.4f), High * 0.5f - 0.32f);
	Frame = float3(0.80f, 0.79f, 0.74f);
}
else if (Family < 9.5f)
{
	Deep = 0.13f; Bars = 6.0f;
	Hole = float2(min(0.55f, Bay * 0.5f - 0.4f), High * 0.5f - (Level < 1.5f ? 0.52f : 0.78f));
	Frame = float3(0.88f, 0.87f, 0.83f); Trim = float3(0.80f, 0.78f, 0.72f);
}
else if (Family < 10.5f)
{
	Skin = 2.0f; Lift = -0.05f; Deep = 0.24f; Leaf = true; Rail = Vary > 0.45f; Bars = 5.0f;
	Hole = float2(min(0.56f, Bay * 0.5f - 0.75f), min(1.05f, High * 0.5f - 0.38f));
	Frame = float3(0.62f, 0.55f, 0.44f);
}
else if (Family < 11.5f)
{
	Skin = 5.0f; Deep = 0.15f; Coated = 0.12f; Bars = 3.0f;
	Hole = float2(Bay * 0.5f - 0.34f, min(0.86f, High * 0.5f - 0.5f));
	Frame = float3(0.62f, 0.64f, 0.65f);
}
else if (Family < 12.5f)
{
	Skin = 1.0f; Lift = -0.08f; Deep = 0.48f; Bars = 3.0f;
	Hole = float2(min(0.95f, Bay * 0.5f - 0.7f), High * 0.5f - 0.72f);
	Frame = float3(0.22f, 0.22f, 0.20f);
}
else
{
	Skin = 2.0f; Deep = 0.22f; Coated = 0.15f;
	float Slip = Z.Dice(float2(Column, Level) + Seed * 30.0f);
	Hole = float2(Bay * lerp(0.24f, 0.40f, Slip), High * 0.5f - 0.20f);
	P.x -= (Slip - 0.5f) * (Bay - Hole.x * 2.0f - 0.3f);
	Frame = float3(0.14f, 0.15f, 0.16f);
}
bool Back = Role > 0.5f && Role < 1.5f, Blank = Role > 1.5f || Crown;
if (Back && !(Family > 3.5f && Family < 5.5f) && !(Family > 6.5f && Family < 7.5f))
{
	// Backs are plain: common brick or render, smaller windows, no ornament.
	if (Skin > 0.5f && Skin < 1.5f)
	{
		Base = lerp(Base, float3(0.55f, 0.43f, 0.34f), 0.7f);
		Skin = 0.0f;
	}
	Hole = float2(min(0.52f, Bay * 0.5f - 0.3f), min(0.80f, High * 0.5f - 0.5f));
	Lift = 0.0f; Deep = 0.17f; Infill = 0.0f; Bars = 1.0f;
	Rail = Leaf = Tall = Wide = false;
	Trim = Base * 1.06f;
	if (Z.Dice(float2(Column, Seed * 90.0f)) > 0.72f) Blank = true;
}
float Street = 0.0f, Door = 0.0f, Lobby = 0.0f;
if (Ground)
{
	float Id = Z.Dice(float2(Column, Seed * 77.0f));
	Infill = 0.0f; Bars = 0.0f;
	Leaf = Rail = Tall = Wide = false;
	if (Back)
	{
		Door = fmod(Column + floor(Seed * 97.0f) + 300.0f, 3.0f) < 0.5f ? 1.0f : 0.0f;
		Hole = Door > 0.5f ? float2(min(1.35f, Bay * 0.5f - 0.25f), min(1.45f, High * 0.5f - 0.3f)) : float2(min(0.6f, Bay * 0.5f - 0.3f), 0.5f);
		Lift = Door > 0.5f ? Hole.y - High * 0.5f : High * 0.5f - 1.3f;
		Deep = 0.25f;
	}
	else if (Family > 3.5f && Family < 5.5f || Family > 6.5f && Family < 7.5f)
	{
		Lobby = 1.0f;
		Hole = float2(Bay * 0.5f - 0.16f, High * 0.5f - 0.3f);
		Lift = -0.28f; Deep = Family > 6.5f ? 0.9f : 0.24f; Coated = 0.08f;
		Coat = float3(0.92f, 0.96f, 0.95f);
	}
	else if (Shops)
	{
		// One bay in three has the door, and its glass reaches the pavement.
		Street = 1.0f;
		Door = fmod(Column + floor(Seed * 97.0f) + 300.0f, 3.0f) < 0.5f ? 1.0f : 0.0f;
		float Foot = Door > 0.5f ? 0.06f : 0.48f, Head = High - 1.02f;
		Hole = float2(Bay * 0.5f - 0.24f, (Head - Foot) * 0.5f);
		Lift = (Head + Foot) * 0.5f - High * 0.5f;
		Deep = Door > 0.5f ? 0.75f : 0.26f; Coated = 0.06f;
		// One shop, one paint, over all of its bays.
		float Owner = Z.Dice(float2(floor((Column + floor(Seed * 31.0f)) / (2.0f + step(0.5f, frac(Seed * 7.0f)))), Seed * 45.0f));
		Frame = lerp(float3(0.12f, 0.13f, 0.13f), lerp(float3(0.17f, 0.22f, 0.20f), float3(0.27f, 0.15f, 0.12f), step(0.5f, frac(Owner * 7.0f))), step(0.5f, frac(Owner * 3.0f)));
		if (Skin < 0.5f && Vary > 0.3f) Skin = 1.0f;
		if (Skin > 0.5f && Skin < 1.5f) Base = lerp(Base, Trim, 0.4f);
	}
	else
	{
		Door = step(0.86f, Id);
		Hole = Door > 0.5f ? float2(min(1.1f, Bay * 0.5f - 0.3f), min(1.55f, High * 0.5f - 0.3f)) : float2(min(0.75f, Bay * 0.5f - 0.35f), High * 0.5f - 0.95f);
		Lift = Door > 0.5f ? Hole.y - High * 0.5f + 0.05f : 0.12f;
		Deep = 0.32f;
		if (Skin < 0.5f) Skin = 1.0f;
		Base = lerp(Base, Trim, 0.55f);
	}
}
// The attic floor of a mansard roof: slate, with dormers.
bool Slate = Attic && !Ground && !Crown && Level > Floors - 1.5f && Role < 1.5f;
if (Slate)
{
	Base = float3(0.31f, 0.33f, 0.36f); Trim = float3(0.74f, 0.72f, 0.66f);
	Skin = 4.0f; Lift = -0.1f; Deep = 0.12f; Bars = 5.0f; Infill = 0.0f;
	Hole = float2(min(0.52f, Bay * 0.5f - 0.4f), High * 0.5f - 0.45f);
	Rail = Leaf = Tall = Wide = false;
}
P.y -= Lift;
bool Opens = !Blank && Hole.x > 0.05f && Hole.y > 0.05f;
float Inside = !Opens ? 0.0f : (Wide ? 1.0f : Z.Bar(P.x, Hole.x, Pixel.x, Bay)) * (Tall ? 1.0f : Z.Bar(P.y, Hole.y, Pixel.y, Ground ? 99.0f : High));
float Near = 1.0f - smoothstep(0.05f, 0.30f, Fine);

// The face of the wall, or the side of an opening, which is made of the same stuff.
float Turned = Opens && !Wide && Inside > 0.5f && Fine < 0.06f ? (sign(Sight.x) * Hole.x - P.x) / (abs(Sight.x) < 0.0001f ? 0.0001f : Sight.x) : 99.0f;
bool Cheek = Turned < Deep && (Tall || abs(P.y + Sight.y * Turned) < Hole.y);
float2 Lean = float2(0.0f, 0.0f);
float3 Wall = Base;
float Rough = 0.86f, Clear = 1.0f - smoothstep(0.025f, 0.11f, sqrt(length(DX) * length(DY)));
if ((Inside < 0.997f || Cheek) && (Skin < 2.5f || Skin > 3.5f) && Clear > 0.0f)
{
	float2 At = Spot + Seed * float2(37.0f, 0.0f), GX = DX, GY = DY;
	if (Cheek) { At.x += Turned; GX.x = GX.y; GY.x = GY.y; }
	float3 Scan, Form, Mean;
	float Share = 1.0f, Slope = 1.0f;
	if (Skin < 0.5f)
	{
		float2 Fit = float2(1.0f, -1.0f) / 1.4f;
		Scan = Texture2DSampleGrad(BrickColour, BrickColourSampler, At * Fit, GX * Fit, GY * Fit).rgb;
		Form = Texture2DSampleGrad(BrickForm, BrickFormSampler, At * Fit, GX * Fit, GY * Fit).rgb;
		Mean = float3(0.2824f, 0.1389f, 0.0842f);
	}
	else if (Skin < 1.5f)
	{
		// Every block shows another part of the stone. City stone was sawn or rubbed smooth.
		float Course = Ground ? 0.62f : 0.48f, Row = floor(Spot.y / Course);
		At += float2(Z.Dice(float2(floor(Spot.x / (Course * 2.1f) + 0.5f * abs(fmod(Row, 2.0f))), Row)), Z.Dice(float2(Row, floor(Seed * 9.0f)))) * 11.0f;
		float2 Fit = float2(1.0f, -1.0f) / 1.23f;
		Scan = Texture2DSampleGrad(StoneColour, StoneColourSampler, At * Fit, GX * Fit, GY * Fit).rgb;
		Form = Texture2DSampleGrad(StoneForm, StoneFormSampler, At * Fit, GX * Fit, GY * Fit).rgb;
		Mean = float3(0.4992f, 0.4806f, 0.3497f);
		Share = Slope = 0.5f;
	}
	else
	{
		float2 Fit = float2(1.0f, -1.0f) / 4.0f;
		Scan = Texture2DSampleGrad(CastColour, CastColourSampler, At * Fit, GX * Fit, GY * Fit).rgb;
		Form = Texture2DSampleGrad(CastForm, CastFormSampler, At * Fit, GX * Fit, GY * Fit).rgb;
		Mean = float3(0.0911f, 0.0847f, 0.071f);
		Share = 0.6f; Slope = 0.7f;
	}
	float3 Wear = clamp(Scan / Mean, 0.25f, 2.4f);
	// The scan's red bricks lie in grey mortar. On pale brick only light and dark count.
	float Keep = Skin < 0.5f ? clamp((Base.r - Base.b) * 2.6f - 0.1f, 0.0f, 0.9f) : 0.35f;
	float Grey = dot(Wear, float3(0.3f, 0.59f, 0.11f));
	Wear = lerp(float3(Grey, Grey, Grey), Wear, Keep);
	Wall *= pow(lerp(float3(1.0f, 1.0f, 1.0f), Wear, Share * Clear), 0.4545f);
	Lean = (Form.xy * 2.0f - 1.0f) * Slope * Clear;
}
if (Skin < 0.5f) Wall *= 0.92f + 0.16f * Z.Cloud(Spot * float2(0.35f, 0.8f) + Seed * 50.0f);
else if (Skin < 1.5f)
{
	float Course = Ground ? 0.62f : 0.48f;
	float2 Block = float2(Spot.x / (Course * 2.1f) + 0.5f * abs(fmod(floor(Spot.y / Course), 2.0f)), Spot.y / Course), From = frac(Block) - 0.5f, Room2 = (0.5f - abs(From)) * float2(Course * 2.1f, Course);
	float Cut = Ground && Role < 0.5f ? 0.035f : 0.012f, Edge = min(Room2.x, Room2.y), Sharp = 1.0f - smoothstep(Cut * 0.7f, Cut * 3.0f, Fine);
	Lean += (Room2.x < Room2.y ? float2(sign(From.x), 0.0f) : float2(0.0f, sign(From.y))) * 0.8f * smoothstep(Cut, Cut * 0.35f, Edge) * Sharp;
	// No two blocks come from the same bed of the quarry.
	float Bed = Z.Dice(floor(Block) + floor(Seed * 90.0f));
	Wall *= lerp(float3(1.0f, 1.0f, 1.0f), lerp(float3(0.90f, 0.90f, 0.92f), float3(1.10f, 1.07f, 1.01f), Bed), 1.0f - smoothstep(0.08f, 0.35f, Fine));
	Wall *= 1.0f - (Ground && Role < 0.5f ? 0.45f : 0.22f) * smoothstep(Cut + Fine, Cut * 0.3f, Edge) * Sharp;
}
else if (Skin > 1.5f && Skin < 2.5f && Family > 5.5f && Family < 6.5f || Family > 12.5f)
{
	// Cast in pieces a bay wide and a storey high.
	float2 Seam = (0.5f - abs(frac(UV + float2(0.0f, 0.5f)) - 0.5f)) * Size;
	Wall *= 1.0f - 0.35f * max(Z.One(Seam.x, 0.012f, Pixel.x), Z.One(Seam.y, 0.012f, Pixel.y));
}
else if (Skin > 4.5f)
{
	float2 Tile = frac(Spot / float2(0.24f, 0.08f));
	Wall *= 1.0f - 0.16f * (1.0f - smoothstep(0.02f, 0.10f, min(min(Tile.x, 1.0f - Tile.x), min(Tile.y, 1.0f - Tile.y)))) * (1.0f - smoothstep(0.015f, 0.05f, Fine));
	Rough = 0.42f;
}
else if (Skin > 3.5f)
{
	if (abs(P.x) < Hole.x + 0.17f && abs(P.y - 0.1f) < Hole.y + 0.26f) Wall = Trim;
	else Wall *= (0.86f + 0.28f * Z.Dice(floor(Spot / float2(0.28f, 0.19f)))) * (1.0f - 0.3f * smoothstep(0.80f, 0.98f, frac(Spot.y / 0.19f)) * Near);
}
// Rain leaves long streaks. Streets leave soot near the ground.
float Height = Ground ? (UV.y + 1.0f) * High : 9.0f;
float Grime = Z.Cloud(float2(Spot.x * 1.3f + Seed * 90.0f, Spot.y * 0.05f)) * 0.6f + Z.Cloud(float2(Spot.x * 0.22f, Spot.y * 0.09f) + Seed * 31.0f) * 0.4f;
if (Skin < 2.5f || Skin > 3.5f) Wall *= lerp(1.05f, 0.86f, smoothstep(0.35f, 0.85f, Grime)) * lerp(0.80f, 1.0f, smoothstep(0.0f, 1.5f, Height));
else Wall = lerp(Frame, Base, 0.3f);
// Old side walls keep the ghosts of repairs.
if (Role > 1.5f) Wall *= 0.86f + 0.22f * Z.Cloud(Spot * float2(0.13f, 0.21f) + Seed * 40.0f);

Glow = float3(0.0f, 0.0f, 0.0f);
float Strength = 1.0f - smoothstep(0.10f, 0.55f, Fine), Occlusion_ = 1.0f;
if (Opens && !Slate && !Tall && !Wide && (Skin < 1.5f || (Leaf || Family > 7.5f && Family < 8.5f)))
{
	// Sill, lintel and surround.
	float Lintel = Z.One(P.y - Hole.y - 0.13f, 0.13f, Pixel.y) * Z.One(P.x, Hole.x + 0.14f, Pixel.x), Sill = Z.One(P.y + Hole.y + 0.07f, 0.07f, Pixel.y) * Z.One(P.x, Hole.x + 0.16f, Pixel.x);
	bool Dressed2 = Family > 7.5f && Family < 8.5f || Family > 11.5f && Family < 12.5f || Leaf && Vary > 0.6f;
	float Edge = Dressed2 ? Z.One(P.x, Hole.x + 0.16f, Pixel.x) * Z.One(P.y, Hole.y + 0.02f, Pixel.y) : 0.0f;
	float Dressed = max(max(Lintel * (Family > 8.5f && Family < 9.5f && Vary < 0.5f ? 0.0f : 1.0f), Sill), Edge) * Strength * 0.92f * (Back ? 0.5f : 1.0f);
	Wall = lerp(Wall, Trim * (0.94f + 0.12f * Grime), Dressed);
	Lean *= 1.0f - 0.75f * Dressed;
	Lean.y += Strength * Near * (Z.One(P.y + Hole.y + 0.012f, 0.012f, Pixel.y) - 0.8f * Z.One(P.y + Hole.y + 0.135f, 0.012f, Pixel.y)) * Z.One(P.x, Hole.x + 0.16f, Pixel.x);
	// The sill throws a line of shade, and rain draws dark tongues from both of its ends.
	Wall *= 1.0f - 0.42f * Z.One(P.y + Hole.y + 0.20f, 0.05f, Pixel.y) * Z.One(P.x, Hole.x + 0.16f, Pixel.x) * Strength;
	float Below = -(P.y + Hole.y + 0.14f);
	if (Below > 0.0f) Wall *= 1.0f - 0.26f * exp(-Below * 1.5f) * exp(-9.0f * abs(abs(P.x) - Hole.x - 0.06f)) * (0.4f + Z.Cloud(float2(Spot.x * 14.0f, Spot.y * 0.6f))) * Strength;
}
if (Leaf && Opens)
{
	float Side = Z.One(abs(P.x) - Hole.x * 1.5f - 0.03f, Hole.x * 0.5f, Pixel.x) * Z.One(P.y, Hole.y, Pixel.y);
	float3 Paint = Vary < 0.3f ? float3(0.20f, 0.30f, 0.24f) : Vary < 0.6f ? float3(0.36f, 0.26f, 0.19f) : Vary < 0.8f ? float3(0.30f, 0.38f, 0.44f) : float3(0.58f, 0.54f, 0.46f);
	Paint *= 0.80f + 0.30f * step(0.5f, frac(P.y / 0.09f)) * Near + 0.10f * (1.0f - Near);
	Wall = lerp(Wall, Paint, Side * (1.0f - smoothstep(0.2f, 0.7f, Fine)));
	Lean *= 1.0f - Side;
}
if (Street > 0.5f)
{
	// The band over the windows, where names go. Each shop built its own: a sunk stone panel, painted boards, small panes, or slats.
	float Unit = floor((Column + floor(Seed * 31.0f)) / (2.0f + step(0.5f, frac(Seed * 7.0f)))), Make = Z.Dice(float2(Unit, floor(Seed * 251.0f) + 3.0f)), Y = Height - (High - 0.60f);
	float Band = Z.One(Y, 0.40f, Pixel.y), Detail = 1.0f - smoothstep(0.02f, 0.09f, Fine);
	float3 Paint = lerp(Frame * 1.25f, Trim * 0.82f, step(0.6f, frac(Make * 19.0f))), Face = Make < 0.34f ? Wall * 1.04f : Paint;
	if (Make < 0.66f)
	{
		float Boards = Make < 0.34f ? 1.0f : max(2.0f, floor(Bay / 1.15f + 0.5f)), Part = Bay / Boards, X = (frac(Spot.x / Part) - 0.5f) * Part;
		float2 Left = float2(Part * 0.5f - 0.10f - abs(X), 0.29f - abs(Y));
		float Edge = min(Left.x, Left.y);
		Face *= lerp(1.0f, Edge > 0.0f ? 0.93f : 1.05f, Detail) * (1.0f - 0.42f * smoothstep(0.018f, 0.004f, abs(Edge)) * Detail);
		Lean += (Left.x < Left.y ? float2(-sign(X), 0.0f) : float2(0.0f, -sign(Y))) * 0.9f * smoothstep(0.030f, 0.012f, abs(Edge - 0.018f)) * Detail * Band;
	}
	else if (Make < 0.84f)
	{
		float2 Small = float2(Bay / floor(Bay / 0.34f + 0.5f), 0.39f), At = (frac(float2(Spot.x, Y) / Small) - 0.5f) * Small;
		float Lead = 1.0f - Z.Bar(At.x, Small.x * 0.5f - 0.022f, Pixel.x, Small.x) * Z.Bar(At.y, Small.y * 0.5f - 0.022f, Pixel.y, Small.y);
		Face = lerp(lerp(float3(0.21f, 0.25f, 0.26f), float3(0.50f, 0.44f, 0.33f), 0.25f + 0.45f * Z.Dice(floor(float2(Spot.x, Y) / Small) + Unit)), Paint, Lead);
	}
	else Face *= lerp(0.72f, lerp(1.12f, 0.42f, smoothstep(0.35f, 0.95f, frac(Y / 0.075f))), 1.0f - smoothstep(0.02f, 0.06f, Fine));
	Face *= 0.90f + 0.20f * Z.Cloud(float2(Spot.x * 5.0f, Spot.y * 0.8f) + Seed * 60.0f);
	Wall = lerp(Wall, Face, Band) * (1.0f - 0.42f * smoothstep(0.26f, 0.0f, 0.40f - Y) * Band);
	float Ledge = Z.One(abs(Y) - 0.42f, 0.035f, Pixel.y);
	Wall = lerp(Wall, Make < 0.34f ? Trim : Paint, Ledge);
	Lean = lerp(Lean, float2(0.0f, 0.5f * Detail), Ledge);
	if (Make > 0.34f) Lean *= 1.0f - 0.8f * Band;
	Wall *= 1.0f - 0.40f * Z.One(Y - 0.33f, 0.04f, Pixel.y) - 0.35f * Z.One(Y + 0.50f, 0.035f, Pixel.y);
}
else if (!Ground && !Crown && Skin < 1.5f && Role < 0.5f && fmod(Variant, 3.0f) < 0.5f && !Tall)
{
	// A thin course between the storeys.
	float Line = (frac(UV.y + 0.5f) - 0.5f) * High;
	Wall = lerp(Wall, Trim, Z.Bar(Line, 0.07f, Pixel.y, High) * 0.55f);
	Lean.y += Near * (Z.One(Line - 0.06f, 0.012f, Pixel.y) - Z.One(Line + 0.06f, 0.012f, Pixel.y));
}
else if (Tall && Skin < 1.5f && !Ground && Range < 400.0f)
{
	// Piers are fluted.
	float Flute = abs(abs(P.x) - Bay * 0.5f + 0.21f);
	Lean.x += -sign(P.x) * 0.7f * Z.One(Flute - 0.07f, 0.02f, Pixel.x) * Near;
	Wall *= 1.0f - 0.22f * Z.One(Flute, 0.05f, Pixel.x) * Near;
}

float3 Colour = Z.Linear(Wall);
Normal = normalize(float3(Lean, 1.0f));
Metal = Skin > 2.5f && Skin < 3.5f ? 0.5f : 0.0f;
Shine = 0.5f;
if (Skin > 2.5f && Skin < 3.5f) Rough = 0.42f;

if (Inside > 0.003f)
{
	// The back of the opening: glass in its frame, or a panel between two storeys.
	float2 Q = P + Sight * Deep, B = clamp(Q, -Hole, Hole), Toward = float2(Sight.x < 0.0f ? min(Sight.x, -0.0001f) : max(Sight.x, 0.0001f), Sight.y < 0.0f ? min(Sight.y, -0.0001f) : max(Sight.y, 0.0001f)), StepTo = (sign(Toward) * Hole - P) / Toward;
	float Past = max((abs(Q.x) - Hole.x) / Pixel.x, (abs(Q.y) - Hole.y) / Pixel.y), T = clamp(min(StepTo.x, StepTo.y), 0.0f, Deep);
	bool Side = StepTo.x < StepTo.y;
	float Reveal = saturate(Past + 0.5f) * (1.0f - smoothstep(Deep * 0.8f, Deep * 2.5f, Fine));
	float2 Pane = B, Half = Hole, Cell = float2(Column, Level);
	if (Tall)
	{
		float V = UV.y + Sight.y * Deep / High;
		Cell.y = floor(V);
		Pane.y = (frac(V) - 0.5f - Infill * 0.5f) * High;
		Half.y = High * (1.0f - Infill) * 0.5f;
	}
	if (Wide)
	{
		float Unit = Bay / max(1.0f, floor(Bay / 1.55f + 0.5f)), U = (Spot.x + Sight.x * Deep) / Unit;
		Cell.x = floor(U);
		Pane.x = (frac(U) - 0.5f) * Unit;
		Half.x = Unit * 0.5f;
	}
	float Id = Z.Dice(Cell + floor(Seed * 251.0f)), Thin = 1.0f - smoothstep(0.10f, 0.5f, Fine);
	float Panel = Tall ? 1.0f - Z.Bar(Pane.y, Half.y, Pixel.y, High) : 0.0f;
	float Bead = Family > 3.5f && Family < 4.5f ? 0.03f : 0.06f;
	float Sash = max(1.0f - Z.Bar(Pane.x, Half.x - Bead, Pixel.x, Wide ? Half.x * 2.0f : Bay), 1.0f - Z.Bar(Pane.y, Half.y - Bead, Pixel.y, Tall ? High : 99.0f));
	float Lines = 0.0f;
	if (Ground && (Street > 0.5f || Lobby > 0.5f))
	{
		Lines = Z.One(Pane.y - Half.y + 0.75f, 0.035f, Pixel.y);
		if (Door > 0.5f || Lobby > 0.5f) Lines = max(Lines, max(Z.One(abs(Pane.x) - 0.95f, 0.04f, Pixel.x), Z.One(Pane.x, 0.035f, Pixel.x) * step(Pane.y, Half.y - 0.75f)));
		else Lines = max(Lines, Z.One(abs(Pane.x) - Half.x * 0.34f, 0.025f, Pixel.x));
	}
	else if (Ground) Lines = Z.One(Pane.x, 0.05f, Pixel.x);
	else if (Bars < 0.5f) Lines = 0.0f;
	else if (Bars < 1.5f) Lines = max(Z.One(Pane.y, 0.035f, Pixel.y), Half.x > 0.66f ? Z.One(Pane.x, 0.045f, Pixel.x) : 0.0f);
	else if (Bars < 2.5f) Lines = max(Z.One(abs(Pane.x) - Half.x * 0.48f, 0.05f, Pixel.x), Z.One(Pane.y, 0.035f, Pixel.y) * step(Half.x * 0.48f, abs(Pane.x)));
	else if (Bars < 3.5f) Lines = max(Z.One(Pane.x, 0.05f, Pixel.x) * step(0.8f, Half.x), Z.One(Pane.y, 0.035f, Pixel.y));
	else if (Bars < 4.5f) Lines = Z.One(Pane.x - Half.x * 0.1f, 0.04f, Pixel.x);
	else if (Bars < 5.5f) Lines = max(Z.One(Pane.x, 0.05f, Pixel.x), Z.One(Pane.y - Half.y * 0.45f, 0.025f, Pixel.y));
	else Lines = max(Z.One(abs(Pane.x) - Half.x / 3.0f, 0.018f, Pixel.x), max(Z.One(Pane.y, 0.035f, Pixel.y), Z.One(abs(Pane.y) - Half.y * 0.5f, 0.016f, Pixel.y)));
	Sash = max(Sash, Lines * Thin);
	bool Shutter = Back && Ground && Door > 0.5f;
	float Glass = Shutter ? 0.0f : (1.0f - Sash) * (1.0f - Panel);

	// Behind the glass: a dark room with blinds or curtains, and close by a real one.
	float ShopLight = max(Street, Lobby);
	float3 Behind = ShopLight > 0.5f ? float3(0.15f, 0.13f, 0.10f) : float3(0.060f, 0.068f, 0.078f) * (0.6f + 0.9f * Id) + float3(0.10f, 0.075f, 0.040f) * step(0.86f, Id);
	float Close = (1.0f - smoothstep(60.0f, 110.0f, Range)) * (1.0f - smoothstep(0.05f, 0.2f, Fine));
	if (Close > 0.0f && (ShopLight > 0.5f || Id > 0.25f))
	{
		float2 Low = float2(-Bay * 0.5f, -High * 0.5f - Lift + 0.02f), Up = float2(Bay * 0.5f, High * 0.5f - Lift - 0.3f), At = clamp(Pane, Low + 0.01f, Up - 0.01f);
		float3 Seen = Z.Room(At, normalize(float3(Sight, 1.0f)), Low, Up, ShopLight > 0.5f ? 6.5f : 4.2f, Id, ShopLight);
		if (Street > 0.5f && Door < 0.5f)
		{
			// What stands in the window: a plinth with boxes and bottles, and here and there a dressed figure.
			float2 Show = B + Sight * 0.55f;
			float Rise = Show.y + Hole.y - 0.34f, Kind = frac(Id * 23.0f), Step = Kind < 0.4f ? 0.16f : Kind < 0.7f ? 0.09f : 0.27f, Item = Show.x / Step, Pick = Z.Dice(float2(floor(Item) + Column * 9.0f, floor(Id * 31.0f)));
			float Tall2 = Pick < 0.30f ? 0.0f : Kind < 0.4f ? 0.10f + Pick * 0.22f : Kind < 0.7f ? 0.26f + 0.06f * Pick : 0.10f + Pick * 0.5f, Broad = Kind > 0.4f && Kind < 0.7f ? lerp(0.034f, 0.012f, smoothstep(Tall2 * 0.55f, Tall2 * 0.75f, Rise)) : Step * 0.42f;
			float There = step(Rise, Tall2) * step(abs(frac(Item) - 0.5f) * Step, Broad);
			float3 Thing = lerp(lerp(float3(0.55f, 0.48f, 0.38f), float3(0.22f, 0.28f, 0.30f), step(0.6f, frac(Pick * 11.0f))), float3(0.45f, 0.17f, 0.12f), step(0.84f, frac(Pick * 17.0f)));
			if (Id > 0.62f)
			{
				float Slot = Show.x / 1.15f, Who = Z.Dice(float2(floor(Slot), Id * 9.0f)), X = abs(frac(Slot) - 0.5f) * 1.15f;
				float Body = Rise < 0.75f ? lerp(0.17f, 0.13f, Rise / 0.75f) : Rise < 1.0f ? lerp(0.12f, 0.20f, (Rise - 0.75f) / 0.25f) : Rise < 1.17f ? 0.205f - 0.9f * (Rise - 1.0f) : Rise < 1.24f ? 0.04f : 0.075f * sqrt(max(0.0f, 1.0f - pow(abs((Rise - 1.34f) / 0.11f), 2.0f)));
				float Figure = step(X, Body) * step(0.05f, Rise) * step(Rise, 1.45f) * step(0.35f, Who);
				float3 Cloth = Rise > 1.17f ? float3(0.62f, 0.57f, 0.50f) : lerp(lerp(float3(0.18f, 0.20f, 0.26f), float3(0.50f, 0.44f, 0.36f), frac(Who * 5.0f)), float3(0.42f, 0.16f, 0.15f), step(0.8f, frac(Who * 13.0f)));
				Thing = lerp(Thing, Cloth * (1.0f - 0.45f * X / max(Body, 0.02f)), Figure);
				There = max(There * step(0.5f, frac(Id * 41.0f)), Figure);
			}
			Seen = lerp(Seen, Rise < 0.0f ? float3(0.27f, 0.25f, 0.22f) : Thing, max(There, step(Rise, 0.0f)));
		}
		Behind = lerp(Behind, pow(max(Seen * 1.5f, 0.0f), 1.7f) * lerp(0.42f, 0.70f, ShopLight), Close);
	}
	bool Coated2 = Family > 3.5f && Family < 5.5f;
	if (ShopLight < 0.5f && (!(Family > 3.5f && Family < 4.5f) || Id > 0.75f))
	{
		float Blind = step(0.42f, frac(Id * 13.0f)) * smoothstep(-Pixel.y, Pixel.y, Pane.y - Half.y * (1.0f - 1.7f * frac(Id * 7.3f)));
		float Curtain = Family > 0.5f && Family < 7.5f || Back || Family > 10.5f && Family < 11.5f || Family > 12.5f ? 0.0f : step(0.7f, frac(Id * 29.0f)) * smoothstep(Half.x * 0.55f, Half.x * 0.62f, abs(Pane.x));
		float3 Cloth = lerp(float3(0.46f, 0.44f, 0.38f), float3(0.30f, 0.29f, 0.27f), frac(Id * 3.0f)) * (Coated2 ? 0.30f : 0.75f);
		Behind = lerp(Behind, Cloth * (0.9f + 0.1f * step(0.3f, frac(Pane.y / 0.05f)) * Near), max(Blind, Curtain) * 0.85f);
	}
	// The sun reaches in only as far as the edges let it.
	float2 Falls = B + Slant * Deep * -1.0f, Soft = max(Pixel, 0.03f);
	float SunIn = (Wide ? 1.0f : saturate((Hole.x - abs(Falls.x)) / Soft.x + 0.5f)) * (Tall ? 1.0f : saturate((Hole.y - abs(Falls.y)) / Soft.y + 0.5f));
	SunIn = lerp(SunIn, clamp(1.0f - Deep * (Tall ? 0.0f : abs(Slant.y) / Hole.y) * 0.5f - Deep * (Wide ? 0.0f : abs(Slant.x) / Hole.x) * 0.5f, 0.15f, 1.0f), smoothstep(Deep * 0.7f, Deep * 2.0f, Fine));
	float2 SideFalls = P + Sight * T - Slant * T;
	float SideSun = (Wide ? 1.0f : saturate((Hole.x - abs(SideFalls.x)) / Soft.x + 0.5f)) * (Tall ? 1.0f : saturate((Hole.y - abs(SideFalls.y)) / Soft.y + 0.5f));
	float Lit = Facing > 0.02f ? 1.0f : 0.0f, Dim = lerp(1.0f, lerp(0.22f, 1.0f, SunIn), Lit);

	// Each pane hangs a little differently, so a tower never mirrors one smooth picture.
	float2 Tilt = (float2(Z.Dice(Cell + 5.0f), Z.Dice(Cell + 11.0f)) - 0.5f) * (Coated2 || Wide ? 0.009f : 0.03f) + (Z.Cloud(Spot * 0.8f + Seed * 9.0f) - 0.5f) * 0.012f * Near;
	float3 Mirror = normalize(float3(Tilt, 1.0f)), Bounce = reflect(-Eye, Mirror);
	// The glass of offices is coated.
	if (Coated > 0.16f) Coated += 0.08f + 0.20f * Vary;
	float Glance = pow(1.0f - saturate(dot(Mirror, Eye)), 5.0f), Share = lerp(Coated, 1.0f, Glance * 0.92f);
	// What stands across the street hides the sky from the glass: a row of buildings with windows of their own.
	float Ahead = 26.0f / max(Bounce.z, 0.04f), Up2 = (Ground ? Height : UV.y * High + 5.0f) + Bounce.y * Ahead, Along = Spot.x + Bounce.x * Ahead, Plot = floor(Along / 23.0f);
	float Roof = (0.25f + 0.85f * Z.Dice(float2(Plot, 3.0f))) * clamp(Floors * High * 0.55f, 9.0f, 80.0f), Blur = clamp(Fine * 3.0f + Ahead * 0.01f, 0.2f, 4.0f);
	float Built = 1.0f - smoothstep(Roof - Blur, Roof + Blur, Up2);
	float3 Other = lerp(float3(0.15f, 0.15f, 0.155f), float3(0.40f, 0.385f, 0.37f), Z.Dice(float2(Plot, 9.0f)));
	if (Z.Dice(float2(Plot, 17.0f)) > 0.7f) Other = float3(0.30f, 0.36f, 0.40f);
	float2 Their = abs(frac(float2(Along, Up2) / float2(3.1f, 3.6f)) - 0.5f);
	Other *= (1.0f - 0.32f * smoothstep(0.33f, 0.27f, Their.x) * smoothstep(0.36f, 0.30f, Their.y) * (1.0f - smoothstep(90.0f, 260.0f, Ahead))) * lerp(0.55f, 1.0f, smoothstep(0.0f, 14.0f, Up2));
	// It stands opposite, so it has the sun when this wall has none, but for the shade of the street in its lower half. The mirror shines with that
	// light and not with what falls on this wall.
	float3 OtherLight = Sunlight * (max(-Facing, 0.0f) * lerp(0.25f, 1.0f, smoothstep(0.15f, 0.7f, Up2 / Roof + (Z.Dice(float2(Plot, 21.0f)) - 0.5f) * 0.5f)) * 0.9f + float3(0.27f, 0.33f, 0.43f)) * 0.3183f;
	Other = lerp(Other, float3(0.10f, 0.105f, 0.11f), 1.0f - smoothstep(-1.0f, 1.0f, Up2));
	float3 Mirrored = Other * OtherLight;
	// From high up a pane shows the town below, over the roofs across the street, and paler with distance. Unreal's own reflection
	// has nothing below the horizon, so this fades into it a little above.
	if (Bounce.y < 0.10f && Up2 > Roof - Blur)
	{
		float Far = max(Up2 - Roof * 0.4f + 26.0f, 5.0f) / max(-Bounce.y, 0.004f), Under = 1.0f - smoothstep(0.03f, 0.10f, Bounce.y);
		float2 Land = float2(Along + Bounce.x * Far, Far) / 31.0f;
		float Spread = clamp(Fine * Far * 0.02f + 0.02f, 0.02f, 0.9f);
		float Lot = lerp(Z.Dice(floor(Land)), 0.5f, saturate(Spread * 1.4f)), Alley = smoothstep(0.42f, 0.42f + Spread * 0.3f + 0.05f, max(abs(frac(Land.x) - 0.5f), abs(frac(Land.y) - 0.5f)));
		float3 Town = Sunlight * 0.3183f * lerp(lerp(float3(0.10f, 0.10f, 0.105f), float3(0.50f, 0.47f, 0.43f), Lot), float3(0.08f, 0.09f, 0.11f), Alley * 0.8f) * float3(0.56f, 0.62f, 0.70f);
		// The horizon itself is the palest part of the sky. Glass that gives only that back looks like milk.
		float3 Low = dot(Horizon, float3(1.0f, 1.0f, 1.0f)) > 0.0f ? Horizon : Sunlight * float3(0.057f, 0.078f, 0.080f);
		float Pale = dot(Low, float3(0.30f, 0.59f, 0.11f));
		float3 Haze = lerp(float3(Pale, Pale, Pale), Low, 0.35f) * float3(0.50f, 0.70f, 1.02f);
		float Whole = Built + (1.0f - Built) * Under;
		Mirrored = lerp(Mirrored, lerp(Town, Haze, 1.0f - exp(-Far / 900.0f)), 1.0f - Built / max(Whole, 0.001f));
		Built = Whole;
	}

	float3 BackPaint = Z.Linear(lerp(Frame, Spandrel, Panel * step(0.01f, Infill)));
	if (Shutter) BackPaint = Z.Linear(lerp(float3(0.42f, 0.43f, 0.42f), Base * 0.7f, frac(Id * 5.0f)) * (0.84f + 0.22f * step(0.5f, frac(P.y / 0.22f)) * Near));
	// Panels between the storeys of a glass tower are glass too.
	float Gloss = Family > 3.5f && Family < 4.5f ? max(Glass, Panel * 0.85f) : Glass;
	float3 Through = lerp(Behind * lerp(float3(1.0f, 1.0f, 1.0f), Coat, 0.7f), BackPaint, Family > 3.5f && Family < 4.5f ? Panel : 0.0f) * (1.0f - Share);
	float3 PaneColour = Through;
	Glow = Mirrored * Coat * Share * Built * Gloss * (1.0f - Reveal) * Inside;
	// The sky itself comes from Unreal's own reflection. Coated glass gives it back like a dull metal.
	float Metallic2 = saturate((Coated - 0.07f) * 4.0f) * (1.0f - Built);
	PaneColour = lerp(PaneColour, Coat * max(Coated * 1.25f, 0.16f), Metallic2);

	float3 InColour = lerp(BackPaint * Dim, PaneColour * lerp(1.0f, Dim, 0.35f), Gloss);
	float3 InNormal = lerp(float3(0.0f, 0.0f, 1.0f), Mirror, Gloss);
	float InRough = lerp(0.55f, 0.05f, Gloss), InMetal = Metallic2 * Gloss, InShine = lerp(0.4f, lerp(0.9f, 0.05f, Built), Gloss), InOpen = lerp(0.65f / (1.0f + Deep * 0.6f), 1.0f, Gloss * 0.5f);
	// The sides of the opening.
	float3 SideNormal = Side ? float3(-sign(Sight.x), 0.0f, 0.04f) : float3(0.0f, -sign(Sight.y), 0.04f);
	float3 SideColour = Z.Linear(Skin > 2.5f && Skin < 3.5f ? Frame : Cheek ? Wall : lerp(Base, Trim, 0.4f)) * lerp(1.0f, lerp(0.22f, 1.0f, SideSun), Lit);
	InColour = lerp(InColour, SideColour, Reveal);
	InNormal = normalize(lerp(InNormal, SideNormal, Reveal));
	InRough = lerp(InRough, 0.85f, Reveal); InMetal *= 1.0f - Reveal; InShine = lerp(InShine, 0.3f, Reveal);
	InOpen = lerp(InOpen, lerp(0.75f, 0.4f, T / max(Deep, 0.01f)), Reveal);

	// Window units of old houses, one here and there.
	if (Family < 0.5f && !Ground && !Back && frac(Id * 17.0f) < 0.16f)
	{
		float2 Box = float2(P.x, P.y + Hole.y - 0.20f);
		float Unit = Z.One(Box.x, 0.31f, Pixel.x) * Z.One(Box.y, 0.19f, Pixel.y) * Thin;
		InColour = lerp(InColour, float3(0.46f, 0.45f, 0.42f) * (1.0f - 0.55f * Z.Bar(frac(Box.y / 0.045f) - 0.5f, 0.2f, Pixel.y / 0.045f, 1.0f) * step(abs(Box.x), 0.26f) * step(abs(Box.y), 0.14f)), Unit);
		InNormal = normalize(lerp(InNormal, float3(0.0f, 0.0f, 1.0f), Unit));
		InRough = lerp(InRough, 0.5f, Unit); InShine = lerp(InShine, 0.4f, Unit); InOpen = lerp(InOpen, 1.0f, Unit);
	}
	if (Rail && !Ground && Role < 0.5f)
	{
		// Railings stand at the front edge, before everything else.
		bool Balcony = Family > 6.5f && Family < 7.5f;
		float Top = Balcony ? 1.05f : 0.95f, Foot = P.y + Hole.y;
		if ((Balcony || Leaf || Level == 1.0f || Level == Floors - 2.0f || Vary > 0.7f) && Foot < Top + 0.1f)
		{
			float Iron = Z.One(Foot - Top, 0.035f, Pixel.y), Sheet = 0.0f;
			if (Balcony && Vary < 0.55f) Sheet = step(Foot, Top) * 0.55f;
			else Iron = max(Iron, max(Z.Bar((frac(P.x / 0.12f) - 0.5f) * 0.12f, 0.011f, Pixel.x, 0.12f) * step(Foot, Top), Z.One(Foot - 0.08f, 0.02f, Pixel.y)));
			InColour = lerp(InColour, float3(0.10f, 0.13f, 0.13f), Sheet);
			InRough = lerp(InRough, 0.08f, Sheet);
			InNormal = normalize(lerp(InNormal, float3(0.0f, 0.0f, 1.0f), max(Sheet, Iron)));
			InColour = lerp(InColour, float3(0.016f, 0.017f, 0.018f), Iron);
			InRough = lerp(InRough, 0.5f, Iron); InMetal *= 1.0f - Iron;
			InOpen = lerp(InOpen, 1.0f, Iron);
		}
	}
	Colour = lerp(Colour, InColour, Inside);
	Normal = normalize(lerp(Normal, InNormal, Inside));
	Rough = lerp(Rough, InRough, Inside);
	Metal = lerp(Metal, InMetal, Inside);
	Shine = lerp(Shine, InShine, Inside);
	Occlusion_ = lerp(Occlusion_, InOpen, Inside);
}
// What the sunlit street and the walls across it throw back. Unreal works out no such light on Earth.
float Low = Ground ? Height : UV.y * High + 4.5f;
Glow += Colour * (1.0f - Inside * 0.8f) * (1.0f - Metal) * Sunlight * 0.3183f * float3(0.075f, 0.064f, 0.050f) * lerp(1.0f, 0.35f, smoothstep(0.0f, 60.0f, Low));
// Streets between towers get less sky lower down.
Occlusion = Occlusion_ * lerp(0.62f, 1.0f, smoothstep(0.0f, 9.0f, Ground ? Height * 0.4f : UV.y + 2.0f));
Roughness = saturate(Rough);
return saturate(Colour);
