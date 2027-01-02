"""Makes the materials of the water he stirs up, and of the ground he breaks. Run by ZoomiesCore, see zoomies_runner.py.

The shapes come from WaterFx.cpp and ImpactFx.cpp in Source/ZoomiesFlight/Core, and the look of the water from the browser game's src/flyer/water.js.
Tests/water_look.mjs draws the same code in a browser, to look at it without Unreal, and Tests/impact_look.mjs the ground.
"""
VERSION = 9
HOME = "/ZoomiesFlight/Materials"
DEFAULTS = {"Size": 4.0, "Reach": 1.0, "Fade": 1.0}  # so that a preview shows something

# Broken foam: clumps, threads between them and fine bubbles, each fading before it can shimmer. Every number has an f for the Mac.
LACE = """
float Hash(float2 p) { float3 q = frac(float3(p.x, p.y, p.x) * 0.1031f); q += dot(q, q.yzx + 33.33f); return frac((q.x + q.y) * q.z); }
float Noise(float2 p)
{
    float2 i = floor(p);
    float2 f = frac(p);
    f = f * f * (3.0f - 2.0f * f);
    return lerp(lerp(Hash(i), Hash(i + float2(1.0f, 0.0f)), f.x), lerp(Hash(i + float2(0.0f, 1.0f)), Hash(i + float2(1.0f, 1.0f)), f.x), f.y);
}
float Lace(float2 p)
{
    float grain = max(length(ddx(p)), length(ddy(p)));
    float2 warp = float2(Noise(p * 0.6f + 3.1f), Noise(p * 0.6f + 17.0f)) * 2.2f;
    float a = Noise(p * 0.9f + warp);
    float b = Noise(p * 2.3f - warp * 1.3f);
    float c = lerp(Noise(p * 6.1f + warp), 0.5f, smoothstep(0.05f, 0.16f, grain));
    float d = lerp(Noise(p * 15.0f), 0.5f, smoothstep(0.02f, 0.07f, grain));
    float thread = 1.0f - smoothstep(0.0f, 0.13f, abs(b - 0.5f));
    return smoothstep(0.44f, 0.80f, a * 0.34f + b * 0.22f + c * 0.26f + d * 0.18f + thread * 0.17f);
}
"""
# The dent under a low flyer, with ripples racing outwards. Metres, and heights in metres.
WAVE = """
float Stretched(float2 p, float2 Along, float Fast) { float a = dot(p, Along); return length(float2(length(p - Along * a), a * lerp(1.0f, 0.5f, Fast))); }
float Level(float2 p, float2 Along, float Fast, float Push, float Clock)
{
    float r = Stretched(p, Along, Fast);
    float bowl = 1.5f + Fast * 0.8f;
    float dent = r / bowl;
    float rim = (r - bowl * 1.55f) / (bowl * 0.5f);
    return Push * (-0.42f * exp(-dent * dent) + 0.30f * exp(-rim * rim)
        + 0.10f * sin(r * 2.7f - Clock * 11.0f) * exp(-r * 0.26f) * smoothstep(bowl, bowl * 2.0f, r));
}
"""
# The sea itself is solid to look at, so the dent can only be shaded. What stands up from it really stands up.
LIFT = "return max(0.0f, F.Level(Spot, Along, Fast, Push, Clock)) + 0.03f;\n"
PATCH = """
float e = 0.05f;
float r = F.Stretched(Spot, Along, Fast);
float bowl = 1.5f + Fast * 0.8f;
float2 slope = float2(F.Level(Spot + float2(e, 0.0f), Along, Fast, Push, Clock) - F.Level(Spot - float2(e, 0.0f), Along, Fast, Push, Clock),
    F.Level(Spot + float2(0.0f, e), Along, Fast, Push, Clock) - F.Level(Spot - float2(0.0f, e), Along, Fast, Push, Clock)) / (2.0f * e);
float web = F.Lace((Spot - Drift) * 1.15f);
float fine = F.Lace((Spot - Drift) * 2.9f + Clock * 0.3f);
float rim = (r - bowl * 1.6f) / (bowl * 0.62f);
rim = exp(-rim * rim);
float ridge = smoothstep(0.35f, 0.95f, sin(r * 2.7f - Clock * 11.0f)) * exp(-r * 0.22f) * smoothstep(bowl, bowl * 2.2f, r);
float foam = saturate((rim * 1.15f + ridge * 0.55f) * (0.10f + 0.95f * web) + Churn * exp(-r * r * 0.10f) * (0.20f + 0.75f * max(web, fine)));
// At speed the water only breaks once he has passed over it.
float ahead = lerp(1.0f, 1.0f - smoothstep(-0.5f, 3.2f, dot(Spot, Along)), Fast);
foam *= lerp(0.80f, 0.70f, Fast) * ahead;
float shaped = smoothstep(0.02f, 0.34f, length(slope)) * 0.78f * lerp(1.0f, 0.35f + 0.65f * ahead, Fast);
float edge = 1.0f - smoothstep(9.0f, 14.5f, length(Spot));
Opacity = max(shaped, foam * 0.94f) * edge * saturate(max(Push * 1.4f, Churn));
Normal = normalize(float3(-slope.x, -slope.y, 1.0f));
Roughness = lerp(0.08f, 0.85f, foam);
return lerp(float3(0.012f, 0.060f, 0.080f), float3(0.86f, 0.90f, 0.92f), foam);
"""
# The foaming V he leaves behind him. The foam lies still on the water, by its place there: the mesh keeps too few digits for long distances.
WAKE = """
float x = abs(More.x);
float age = More.y;
float2 spot = Place.xy * 0.01f - Drift;
float web = F.Lace(spot * 0.8f);
float fine = F.Lace(spot * 2.1f + 9.0f);
float arm = (x - 0.74f) / lerp(0.24f, 0.13f, smoothstep(0.0f, 0.3f, age));
float middle = 1.0f - smoothstep(0.10f, 0.62f, x);
float fade = pow(saturate(1.0f - age), 1.4f) * smoothstep(0.0f, 0.10f, age);
float solid = lerp(0.22f, 0.08f, smoothstep(0.0f, 0.5f, age));
float foam = (exp(-arm * arm) * 0.95f + middle * 0.80f) * (solid + (1.0f - solid) * max(web, fine * 0.7f));
Opacity = clamp(foam * fade * Rest.x, 0.0f, 0.92f);
Normal = float3(0.0f, 0.0f, 1.0f);
Roughness = 0.85f;
return lerp(float3(0.32f, 0.60f, 0.66f), float3(0.88f, 0.92f, 0.94f), saturate(foam * 1.3f));
"""
# Rings that spread from a splash or a swimmer.
RING = """
float r = length(Spot);
float size = max(Rest.x, 0.01f);
float web = F.Lace(Spot * size * 0.75f + Rest.y * 40.0f);
float thick = clamp(0.75f / size, 0.05f, 0.30f);
float rim = (r - 0.86f + thick * 0.4f) / thick;
float inside = (1.0f - smoothstep(0.55f, 0.85f, r)) * smoothstep(0.25f, 0.7f, More.y);
float left = saturate(1.0f - More.x);
float a = (exp(-rim * rim) * (0.15f + 0.80f * web) + inside * (0.06f + 0.72f * web * web) * left * left) * More.y * pow(left, 1.5f) * (1.0f - smoothstep(0.88f, 1.0f, r));
Opacity = r > 1.0f ? 0.0f : clamp(a, 0.0f, 0.92f);
Normal = float3(0.0f, 0.0f, 1.0f);
Roughness = 0.8f;
return float3(0.86f, 0.91f, 0.93f);
"""
# Droplets and mist.
SPRAY = """
float grain = F.Noise(Spot * 2.3f + More.x * 71.0f) * 0.5f + F.Noise(Spot * 5.3f + More.x * 31.0f) * 0.3f + F.Noise(Spot * 12.0f + More.x * 11.0f) * 0.2f;
Opacity = smoothstep(0.0f, 1.0f, 1.0f - length(Spot) - (0.5f - grain) * 0.8f) * More.y;
Normal = float3(0.0f, 0.0f, 1.0f);
Roughness = 0.6f;
return lerp(float3(0.70f, 0.80f, 0.86f), float3(0.96f, 0.97f, 0.98f), 0.35f + 0.65f * grain);
"""

# Ground cracked by a landing: splinters round the spot, small near it and larger outside, by cells in rings and spokes.
CRACK = """
float2 Pick(float2 p) { return float2(Hash(p), Hash(p + 41.7f)); }
// Straight between its corners, so that what follows it has kinks and no bends.
float Kink(float2 p)
{
    float2 i = floor(p);
    float2 f = frac(p);
    float a = Hash(i + float2(1.0f, 0.0f));
    float b = Hash(i + float2(0.0f, 1.0f));
    return f.x + f.y < 1.0f ? lerp(Hash(i), a, f.x) + (b - Hash(i)) * f.y : Hash(i + float2(1.0f, 1.0f)) + (b - Hash(i + float2(1.0f, 1.0f))) * (1.0f - f.x) + (a - Hash(i + float2(1.0f, 1.0f))) * (1.0f - f.y);
}
float Line(float away, float wide, float soft) { return (1.0f - smoothstep(wide - soft * 0.5f, wide + soft, away)) * saturate(wide / soft * 2.0f); }
// How deep the crack is at a spot: 0 none, 1 through. Metres. A few long cracks run outwards, each as far as it likes and never
// straight, and split on the way. Pieces of rings join some of them near the middle.
float Deep(float2 q, float Size, float Reach, float Seed)
{
    float soft = max(length(ddx(q)), length(ddy(q))) * 0.8f + 0.0008f;
    float far = length(q);
    float2 slow = float2(Noise(q * 0.9f + Seed * 50.0f), Noise(q * 0.9f + Seed * 50.0f + 19.0f)) - 0.5f;
    float2 quick = float2(Kink(q * 3.1f + Seed * 20.0f), Kink(q * 3.1f + Seed * 20.0f + 7.0f)) - 0.5f;
    float2 fine = float2(Kink(q * 13.0f), Kink(q * 13.0f + 11.0f)) - 0.5f;
    float2 p = q + slow * far * 0.55f + quick * min(far, 1.0f) * 0.30f + fine * min(far, 1.0f) * 0.085f;
    float r = length(p);
    float many = 9.0f;
    float turned = atan2(p.y, p.x) / 6.2831853f + 0.5f;
    float cell = floor(turned * many);
    float rough = 0.25f + 1.0f * Noise(q * 6.0f + 5.0f) + 0.9f * Noise(q * 27.0f);
    float deep = 0.0f;
    float before = 0.0f;
    float after = 1.0f;
    float id = 0.0f;
    for (int i = -1; i <= 1; ++i)
    {
        float who = cell + float(i);
        float name = who - many * floor(who / many);
        float2 h = Pick(float2(name + 3.0f, Seed * 97.0f));
        float at = (who + 0.08f + 0.84f * h.x) / many;
        if (at <= turned) { before = at; id = name; }
        float side = (turned - at) * 6.2831853f * r;
        float runs = Size * Reach * lerp(0.26f, 0.97f, h.y * h.y);
        float left = saturate(1.0f - r / (runs + 0.001f));
        deep = max(deep, Line(abs(side), Size * 0.0023f * pow(left, 1.5f) * rough, soft) * step(0.001f, left));
        for (int k = 0; k < 2; ++k)
        {
            float2 b = Pick(float2(name * 5.0f + float(k) + 11.0f, Seed * 61.0f + 2.0f));
            float from = runs * lerp(0.12f, 0.75f, b.x);
            float on = r - from;
            float lean = (b.y > 0.5f ? 1.0f : -1.0f) * lerp(0.35f, 0.9f, frac(b.y * 7.3f));
            float rest = saturate(1.0f - on / (runs * lerp(0.15f, 0.42f, frac(b.x * 9.1f)) + 0.001f)) * step(0.0f, on);
            deep = max(deep, Line(abs(side - lean * on) / sqrt(1.0f + lean * lean), Size * 0.0011f * pow(rest, 0.8f) * rough, soft) * step(0.001f, rest));
        }
    }
    for (int m = 0; m < 3; ++m)
    {
        float2 c = Pick(float2(id * 7.0f + float(m) + 31.0f, Seed * 43.0f + 5.0f));
        float share = (turned - before) * many;
        float ring = Size * (0.05f + 0.085f * float(m)) * lerp(0.75f, 1.35f, c.y) * (1.0f + (share - 0.5f) * (c.x - 0.4f) * 0.9f);
        float there = step(c.x, 0.72f - 0.2f * float(m)) * step(share, 0.35f + 1.4f * c.y) * step(ring, Size * Reach * 0.6f);
        deep = max(deep, there * Line(abs(r - ring), Size * 0.0009f * rough, soft));
    }
    return deep * lerp(1.0f, 0.55f, saturate(far / (Size * 0.8f)));
}
"""
GROUND = """
// Soil: 0 hard, 1 under turf, 2 bare earth, -1 shingles on boards, -2 a flat roof. Tint: the colour of earth, rock or roof there, or nothing.
float soft = saturate(Soil);
float known = step(0.005f, Tint.r + Tint.g + Tint.b);
float2 p = (Where - 0.5f) * 2.0f * Size;
if (Soil < -0.5f)
{
    // The skin is torn off around him: shingles row by row, a flat roof in rags. Below it lies black felt, and then the boards, some of them broken.
    float level = step(Soil, -1.5f);
    float2 shingle = float2(0.30f, 0.145f);
    float shift = 0.15f * frac(floor(p.y / shingle.y) * 0.5f) * 2.0f;
    float2 middle = (floor((p + float2(shift, 0.0f)) / shingle) + 0.5f) * shingle - float2(shift, 0.0f);
    float ragged = (F.Noise(p * 2.3f + Seed * 20.0f) - 0.5f) * 0.20f + (F.Noise(p * 9.0f + Seed * 9.0f) - 0.5f) * 0.08f;
    float away = lerp(length(middle) / Size + (F.Noise(middle * 7.3f + Seed * 40.0f) - 0.5f) * 0.26f, length(p) / Size + ragged, level);
    float torn = step(away, 0.33f * Reach);
    float open = step(length(p) / Size + ragged, 0.24f * Reach);
    float fine = F.Noise(p * 60.0f) * 0.6f + F.Noise(p * 17.0f) * 0.4f;
    float plank = floor(p.y / 0.18f);
    float gap = smoothstep(0.0f, 0.05f, frac(p.y / 0.18f)) * smoothstep(0.0f, 0.05f, 1.0f - frac(p.y / 0.18f));
    float grain = F.Noise(float2(p.x * 3.0f + plank * 7.0f, p.y * 90.0f));
    float3 wood = lerp(float3(0.20f, 0.125f, 0.065f), float3(0.40f, 0.27f, 0.15f), grain) * (0.7f + 0.5f * F.Noise(float2(plank * 3.7f + 0.5f, Seed * 30.0f))) * lerp(0.08f, 1.0f, gap);
    float through = step(length(p * float2(0.75f, 1.0f)) / Size + (F.Noise(float2(plank * 5.3f + 0.5f, step(0.0f, p.x) * 9.0f + Seed * 50.0f)) - 0.5f) * 0.12f + (F.Noise(float2(p.x, p.y * 60.0f)) - 0.5f) * 0.03f, 0.10f * Reach);
    wood = lerp(wood, float3(0.006f, 0.005f, 0.004f), through);
    wood = lerp(wood, lerp(float3(0.13f, 0.125f, 0.115f), float3(0.23f, 0.22f, 0.20f), fine), level);
    float3 felt = lerp(float3(0.014f, 0.014f, 0.015f), float3(0.035f, 0.034f, 0.034f), fine);
    float3 under = lerp(felt, wood, open);
    // Dust and grit that came off lies on what still holds.
    float grime = (1.0f - smoothstep(0.25f, 0.85f, length(p) / Size)) * F.Noise(p * 5.0f + Seed * 15.0f) * 0.45f * Reach;
    Opacity = max(torn * 0.98f, grime) * Fade;
    Normal = float3(0.0f, 0.0f, 1.0f);
    Roughness = 0.92f;
    Specular = 0.2f;
    return lerp(Tint * 0.45f, under, torn);
}
float r = length(p) / Size;
float deep = F.Deep(p, Size, Reach, Seed);
// The rim of a crack is chipped and catches the light on one side.
float chip = F.Deep(p + float2(0.011f, 0.008f), Size, Reach, Seed);
float grit = F.Noise(p * 9.0f + Seed * 30.0f) * 0.5f + F.Noise(p * 31.0f) * 0.5f;
float cloud = F.Noise(p * 1.3f + Seed * 11.0f) * 0.6f + F.Noise(p * 3.7f) * 0.4f;
float powder = (1.0f - smoothstep(0.10f, 0.85f, r + (cloud - 0.5f) * 0.5f)) * (0.35f + 0.65f * grit) * Reach;
float pit = (1.0f - smoothstep(0.05f, 0.20f, r + (cloud - 0.5f) * 0.12f)) * Reach;
float3 dust = lerp(float3(0.30f, 0.27f, 0.23f), float3(0.46f, 0.43f, 0.38f), grit);
dust = lerp(dust, Tint * lerp(0.85f, 1.4f, grit), known);
float3 color = lerp(dust, lerp(float3(0.060f, 0.052f, 0.045f), Tint * 0.35f, known), pit * 0.75f);
color = lerp(color, lerp(float3(0.42f, 0.39f, 0.35f), Tint * 1.5f, known), saturate(chip - deep) * 0.45f);
float cover = max(powder * 0.62f, max(pit * 0.85f, saturate(chip - deep) * 0.4f));
// In soil the top is torn off around him, and crumbs of soil lie on the grass beyond.
float crumbs = F.Noise(p * 6.0f + 3.0f) * 0.36f + F.Noise(p * 17.0f) * 0.32f + F.Noise(p * 45.0f) * 0.32f;
float pebbles = F.Noise(p * 38.0f + 8.0f) * 0.6f + F.Noise(p * 85.0f) * 0.4f;
float bare = (1.0f - smoothstep(0.24f, 0.42f, r + (cloud - 0.5f) * 0.30f + (grit - 0.5f) * 0.10f)) * Reach;
float thrown = smoothstep(0.50f, 0.60f, crumbs + 0.09f - r * 0.32f + (cloud - 0.5f) * 0.55f) * (1.0f - smoothstep(0.55f, 0.95f, r)) * Reach;
float bareTint = known * saturate(Soil - 1.0f);
float3 soil = lerp(lerp(float3(0.017f, 0.011f, 0.0065f), Tint * 0.34f, bareTint), lerp(float3(0.074f, 0.047f, 0.028f), Tint * 0.95f, bareTint), saturate(crumbs * 1.0f + (pebbles - 0.5f) * 1.5f - 0.05f));
soil *= 0.55f + 0.45f * smoothstep(0.32f, 0.50f, pebbles);
color = lerp(color, soil, soft);
cover = lerp(cover, saturate(max(bare * 0.97f, thrown * 0.9f)), soft);
color = lerp(color, float3(0.010f, 0.009f, 0.008f), deep * lerp(1.0f, 0.45f * smoothstep(0.25f, 0.55f, crumbs), soft));
Opacity = saturate(max(cover, deep * lerp(0.97f, 0.6f, soft))) * Fade * (1.0f - smoothstep(0.92f, 1.0f, r));
float2 lump = float2(F.Noise(p * 17.0f + 0.3f) - F.Noise(p * 17.0f - 0.3f), F.Noise(p * 17.0f + 5.3f) - F.Noise(p * 17.0f + 4.7f)) * 1.3f;
lump = (lump + float2(F.Noise(p * 42.0f + 0.3f) - F.Noise(p * 42.0f - 0.3f), F.Noise(p * 42.0f + 5.3f) - F.Noise(p * 42.0f + 4.7f)) * 1.1f) * soft;
Normal = normalize(float3((chip - deep) * 0.5f + lump.x, (chip - deep) * 0.35f + lump.y, 1.0f));
Roughness = 0.95f;
Specular = 0.5f * (1.0f - deep) * (1.0f - 0.7f * soft);
return color;
"""
# What flies about: broken paving, paler and rougher where it broke, darker on top where it was the ground. Or a clod of soil with
# grass on it: dark where the roots are, paler and stonier below.
STONE = """
// Rest.x: 0 hard, 1 under turf, 2 bare earth, -1 a piece of a roof's skin, -2 wood. Tint: the colour of turf, earth, rock or roof there, or nothing.
float3 Tint = float3(Rest.y, Last.x, Last.y);
if (Rest.x < -0.5f)
{
    float fibre = F.Noise(float2(Spot.x * 5.0f, Spot.y * 130.0f + More.x * 60.0f)) * 0.7f + F.Noise(Spot * 30.0f) * 0.3f;
    float3 wood = lerp(float3(0.17f, 0.10f, 0.05f), float3(0.44f, 0.30f, 0.165f), fibre) * (0.7f + 0.5f * More.x);
    float grit = F.Noise(Spot * 170.0f + More.x * 40.0f) * 0.6f + F.Noise(Spot * 45.0f) * 0.4f;
    // Shingles have coloured grit on top and are black felt below.
    float3 skin = lerp(float3(0.022f, 0.021f, 0.021f) * (0.6f + grit), Tint * lerp(0.5f, 1.45f, grit) * (0.8f + 0.35f * More.x), step(0.5f, More.y));
    Opacity = 1.0f;
    Normal = normalize(float3(F.Noise(Spot * 90.0f) - 0.5f, F.Noise(Spot * 90.0f + 9.0f) - 0.5f, 2.0f));
    Roughness = 0.92f;
    return lerp(skin, wood, step(Rest.x, -1.5f));
}
float known = step(0.005f, Tint.r + Tint.g + Tint.b);
float soft = saturate(Rest.x);
float dry = saturate(Rest.x - 1.0f);
float grain = F.Noise(Spot * 5.0f + More.x * 50.0f) * 0.45f + F.Noise(Spot * 23.0f + More.x * 31.0f) * 0.30f + F.Noise(Spot * 90.0f) * 0.25f;
float3 broken = lerp(float3(0.13f, 0.115f, 0.10f), float3(0.27f, 0.245f, 0.21f), grain) * (0.75f + 0.5f * More.x);
float3 top = lerp(float3(0.09f, 0.09f, 0.09f), float3(0.17f, 0.165f, 0.16f), grain);
float3 paving = lerp(lerp(broken, top, More.y), Tint * lerp(0.5f, 1.15f, grain) * (0.8f + 0.35f * More.x), known);
float clods = F.Noise(Spot * 13.0f + More.x * 40.0f) * 0.20f + F.Noise(Spot * 52.0f + More.x * 13.0f) * 0.42f + F.Noise(Spot * 125.0f) * 0.38f;
float3 earth = lerp(lerp(float3(0.015f, 0.0095f, 0.0055f), Tint * 0.3f, dry * known), lerp(float3(0.072f, 0.046f, 0.027f), Tint * 0.95f, dry * known), saturate(clods * 2.0f - 0.5f));
float hair = smoothstep(0.80f, 0.92f, F.Noise(float2(Spot.x * 95.0f + F.Noise(Spot * 11.0f) * 9.0f, Spot.y * 9.0f + More.x * 70.0f)));
earth = lerp(earth, float3(0.16f, 0.12f, 0.078f), hair * 0.5f * (1.0f - dry));
float blades = F.Noise(Spot * float2(150.0f, 60.0f) + More.x * 90.0f) * 0.6f + F.Noise(Spot * 28.0f) * 0.4f;
float3 turf = lerp(float3(0.018f, 0.036f, 0.007f), float3(0.105f, 0.165f, 0.035f), blades);
turf = lerp(turf, Tint * lerp(0.35f, 1.5f, blades), known * 0.75f);
turf = lerp(earth, turf, smoothstep(0.30f, 0.45f, F.Noise(Spot * 9.0f + More.x * 25.0f) + 0.12f));
Opacity = 1.0f;
float rough = lerp(lerp(0.22f, 0.7f, known), 1.1f, soft);
Normal = normalize(float3((F.Noise(Spot * 26.0f) - 0.5f) * rough, (F.Noise(Spot * 26.0f + 9.0f) - 0.5f) * rough, 1.0f));
Roughness = lerp(0.95f, 0.72f + 0.25f * clods, soft * (1.0f - dry) * (1.0f - More.y));  // damp
// Lumps of its own: pebbles and holes.
Normal = normalize(Normal + float3(F.Noise(Spot * 60.0f + 3.0f) - 0.5f, F.Noise(Spot * 60.0f + 17.0f) - 0.5f, 0.0f) * 1.1f * max(soft, known * 0.6f));
return lerp(paving, lerp(earth, turf, smoothstep(0.42f, 0.62f, More.y + (F.Noise(Spot * 22.0f + More.x * 60.0f) - 0.5f) * 0.9f) * step(0.02f, More.y)), soft);
"""
DUST = """
float2 q = Spot * 1.25f + More.x * 57.0f;
float curl = F.Noise(q * 1.1f + Rest.y * 0.12f);
float grain = F.Noise(q * 1.7f + curl * 1.6f - Rest.y * 0.10f) * 0.50f + F.Noise(q * 4.1f + curl * 2.0f) * 0.30f + F.Noise(q * 9.7f) * 0.20f;
float ball = 1.0f - length(Spot);
Opacity = smoothstep(0.0f, 0.75f, ball - (0.62f - grain) * 0.95f) * More.y;
// As if each puff were a ball: its upper side is lit, its hollows are not.
Normal = float3(0.0f, 0.0f, 1.0f);
Roughness = 1.0f;
// Dust is paler than the ground it comes from.
float3 own = lerp(float3(0.42f, 0.40f, 0.37f), float3(0.40f, 0.31f, 0.22f), Rest.x);
float known = step(0.005f, Tint.r + Tint.g + Tint.b);
return lerp(own, lerp(Tint * 1.35f, own, 0.35f), known) * (0.62f + 0.75f * grain);
"""


def inside(functions, code):
    """A custom node is the inside of a function. A structure is the only place in there for functions of its own."""
    return "struct FFunctions\n{\n" + functions + "};\nFFunctions F;\n" + code


def run():
    import unreal
    import zoomies_runner

    edit, props = unreal.MaterialEditingLibrary, unreal.MaterialProperty
    kinds = unreal.CustomMaterialOutputType

    def join(one, out, other, into):
        if not edit.connect_material_expressions(one, out, other, into):
            raise RuntimeError(f"{one.get_name()} could not be joined to {into!r} of {other.get_name()}")

    def make(name, code, pins, lighting=None, lift=None, lifted=("More",), **settings):
        path = f"{HOME}/{name}"
        if unreal.EditorAssetLibrary.does_asset_exist(path):
            made = unreal.load_asset(path)
            edit.delete_all_material_expressions(made)
        else:
            made = unreal.AssetToolsHelpers.get_asset_tools().create_asset(name, HOME, unreal.Material, unreal.MaterialFactoryNew())
        if not made:
            raise RuntimeError(f"{name} could not be made")
        # The blend mode first: Unreal compiles after each setting, and a decal that is still opaque is an error.
        if lighting is not None:
            settings = dict(blend_mode=unreal.BlendMode.BLEND_TRANSLUCENT, translucency_lighting_mode=lighting, two_sided=True)
        for key, value in settings.items():
            made.set_editor_property(key, value)

        def node(kind, x, y, **values):
            one = edit.create_material_expression(made, kind, x, y)
            for key, value in values.items():
                one.set_editor_property(key, value)
            return one

        def number(pin, y):
            return node(unreal.MaterialExpressionScalarParameter, -1000, y, parameter_name=pin, default_value=DEFAULTS.get(pin, 0.0))

        sources = {}
        for index, pin in enumerate(pins):
            y = index * 150
            if pin == "Where":
                sources[pin] = node(unreal.MaterialExpressionTextureCoordinate, -1000, y)
            elif pin in ("Spot", "More", "Rest", "Last"):
                sources[pin] = node(unreal.MaterialExpressionTextureCoordinate, -1000, y, coordinate_index=("Spot", "More", "Rest", "Last").index(pin))
            elif pin == "Tint":
                sources[pin] = node(unreal.MaterialExpressionVectorParameter, -1000, y, parameter_name=pin, default_value=unreal.LinearColor(0.0, 0.0, 0.0, 0.0))
            elif pin == "Place":
                sources[pin] = node(unreal.MaterialExpressionLocalPosition, -1000, y)
            elif pin in ("Along", "Drift"):
                pair = node(unreal.MaterialExpressionAppendVector, -800, y)
                join(number(pin + "X", y), "", pair, "A")
                join(number(pin + "Y", y + 70), "", pair, "B")
                sources[pin] = pair
            else:
                sources[pin] = number(pin, y)

        def custom(text, y, kind, wanted, outputs=()):
            names, extra = [], []
            for pin in wanted:
                one = unreal.CustomInput()
                one.set_editor_property("input_name", pin)
                names.append(one)
            for out, size in outputs:
                one = unreal.CustomOutput()
                one.set_editor_property("output_name", out)
                one.set_editor_property("output_type", size)
                extra.append(one)
            one = node(unreal.MaterialExpressionCustom, -400, y, code=text, output_type=kind, inputs=names, additional_outputs=extra)
            for pin in wanted:
                join(sources[pin], "", one, pin)
            return one

        def out(one, name, into):
            # The first output of a custom node has no name of its own in some versions.
            if not edit.connect_material_property(one, name, into) and not (name == "return" and edit.connect_material_property(one, "", into)):
                raise RuntimeError(f"{path}: {name} could not be connected")

        shine = "Specular = " in code
        drawn = custom(code, 0, kinds.CMOT_FLOAT3, pins,
                       (("Opacity", kinds.CMOT_FLOAT1), ("Normal", kinds.CMOT_FLOAT3), ("Roughness", kinds.CMOT_FLOAT1)) + ((("Specular", kinds.CMOT_FLOAT1),) if shine else ()))
        if shine:
            out(drawn, "Specular", props.MP_SPECULAR)
        for name_, into in (("return", props.MP_BASE_COLOR), ("Opacity", props.MP_OPACITY), ("Normal", props.MP_NORMAL), ("Roughness", props.MP_ROUGHNESS)):
            if name_ != "Opacity" or settings["blend_mode"] != unreal.BlendMode.BLEND_OPAQUE:
                out(drawn, name_, into)
        if lift is not None:
            # Up by the waves, and a little towards the camera, so that the lumps of Google's sea don't show through. Centimetres.
            # The node with the way to the camera only works for pixels. This is for corners: their place, seen from the camera.
            up = node(unreal.MaterialExpressionVertexNormalWS, -400, 900)
            eye = node(unreal.MaterialExpressionWorldPosition, -400, 1000,
                       world_position_shader_offset=unreal.WorldPositionIncludedOffsets.WPT_CAMERA_RELATIVE_NO_OFFSETS)
            high = custom(lift, 700, kinds.CMOT_FLOAT1, lifted)
            names = []
            for pin in ("High", "Up", "Eye"):
                one = unreal.CustomInput()
                one.set_editor_property("input_name", pin)
                names.append(one)
            offset = node(unreal.MaterialExpressionCustom, -150, 800, code="return Up * (High * 100.0f) - Eye * (8.0f / max(length(Eye), 8.0f));", output_type=kinds.CMOT_FLOAT3, inputs=names)
            for one, pin in ((high, "High"), (up, "Up"), (eye, "Eye")):
                join(one, "", offset, pin)
            out(offset, "", props.MP_WORLD_POSITION_OFFSET)
        zoomies_runner.compile_material(made)
        if not unreal.EditorAssetLibrary.save_asset(path, only_if_is_dirty=False):
            raise RuntimeError(f"{path} could not be saved")

    lit, soft = unreal.TranslucencyLightingMode.TLM_SURFACE_PER_PIXEL_LIGHTING, unreal.TranslucencyLightingMode.TLM_VOLUMETRIC_DIRECTIONAL
    patch_pins = ["Spot", "Along", "Fast", "Push", "Clock", "Churn", "Drift"]
    make("M_Water_Patch", inside(LACE + WAVE, PATCH), patch_pins, lit, inside(WAVE, LIFT), patch_pins[:5])
    make("M_Water_Wake", inside(LACE, WAKE), ["Place", "Drift", "More", "Rest"], lit, "return 0.02f;")
    make("M_Water_Ring", inside(LACE, RING), ["Spot", "More", "Rest"], lit, "return 0.02f;")
    make("M_Water_Spray", inside(LACE, SPRAY), ["Spot", "More"], soft)
    translucent, opaque = unreal.BlendMode.BLEND_TRANSLUCENT, unreal.BlendMode.BLEND_OPAQUE
    make("M_Impact_Dust", inside(LACE, DUST), ["Spot", "More", "Rest", "Tint"], soft)
    make("M_Impact_Stone", inside(LACE, STONE), ["Spot", "More", "Rest", "Last"], blend_mode=opaque)
    make("M_Impact_Crack", inside(LACE + CRACK, GROUND), ["Where", "Size", "Reach", "Seed", "Fade", "Soil", "Tint"],
         blend_mode=translucent, material_domain=unreal.MaterialDomain.MD_DEFERRED_DECAL)
