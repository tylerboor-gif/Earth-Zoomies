"""Makes the materials of the finely built pieces of land, then their models from Content/Place (written by tools/showcase).

Content/Place/Shared has what stands in every piece. Each other folder there is one piece: its homes, its ground and two pictures of that.
The game shows a piece only when whole.txt says that all of its models are made, so the ones further out can wait: after
ZOOMIES_MINUTES of them, if start.sh gives a number, run() begins no other piece and comes back to the rest the next time.
"""
import os
import shutil
import time
import zlib
from pathlib import Path

import unreal
import zoomies_runner

HOME = "/ZoomiesShowcase/Materials"
MODELS = "/ZoomiesShowcase/Models"
PLUGIN = Path(__file__).resolve().parents[2]
PLACE = PLUGIN / "Content" / "Place"
MAKER = 12  # one more when what is made from the same files changes
MADE = PLUGIN / "Content" / "Models"
WORDS = {"Small": "grass", "Kit": "window and door", "Trees": "tree", "Ground": "ground", "Homes": "house"}


def far(piece):
    """How many pieces away from the first one, p_0_0. Their names count east and north."""
    _, east, north = piece.split("_")
    return max(abs(int(east)), abs(int(north))), abs(int(east)) + abs(int(north)), piece


def state(folder):
    files = sorted((file.name, file.stat().st_size) for file in (PLACE / folder).iterdir() if file.name != "layout.bin") if (PLACE / folder).is_dir() else []
    return f"{MAKER}-{zlib.crc32(repr(files).encode()):08x}"


PIECES = sorted((file.parent.name for file in PLACE.glob("p_*/layout.bin")), key=far)
LOOK = 6  # one more when only the materials change: no model is made again
VERSION = f"{MAKER}.{LOOK}-{zlib.crc32(' '.join(state(folder) for folder in ('Shared', *PIECES)).encode()):08x}"
SCANS = PLUGIN.parent / "ZoomiesWorld" / "Art"
EDIT = unreal.MaterialEditingLibrary
FLOAT = unreal.CustomMaterialOutputType.CMOT_FLOAT1
FLOAT3 = unreal.CustomMaterialOutputType.CMOT_FLOAT3
COLOUR = unreal.MaterialSamplerType.SAMPLERTYPE_COLOR
LINEAR = unreal.MaterialSamplerType.SAMPLERTYPE_LINEAR_COLOR

# Every number has an f: a double stops the Mac's shader compiler.
# Corner colours are written as people see them, so they are bent back to amounts of light here.
HASH = """
struct FBit
{
    float One(float2 P) { float3 Q = frac(P.xyx * float3(0.1031f, 0.1030f, 0.0973f)); Q += dot(Q, Q.yzx + 33.33f); return frac((Q.x + Q.y) * Q.z); }
    float Soft(float2 P) { float2 I = floor(P), F = frac(P); F = F * F * (3.0f - 2.0f * F); return lerp(lerp(One(I), One(I + float2(1.0f, 0.0f)), F.x), lerp(One(I + float2(0.0f, 1.0f)), One(I + 1.0f), F.x), F.y); }
    float Rough(float2 P) { return Soft(P) * 0.5f + Soft(P * 2.03f + 7.1f) * 0.3f + Soft(P * 4.1f + 3.7f) * 0.2f; }
    // Squares of chance, Least wide or as wide as asked for in each direction by itself, without a jump from one width to the next.
    float Speck(float2 P, float2 Wide, float Least)
    {
        float2 Level = log2(max(Wide, Least) / Least), Low = floor(Level), Part = Level - Low, Size = Least * exp2(Low), Two = Size * 2.0f;
        return lerp(lerp(One(floor(P / Size)), One(floor(P / float2(Two.x, Size.y)) + 7.0f), Part.x), lerp(One(floor(P / float2(Size.x, Two.y)) + 13.0f), One(floor(P / Two) + 29.0f), Part.x), Part.y);
    }
};
FBit Bit;
"""
# Bricks one by one: 203 by 68 millimetres with their joint, each with a tone of its own, some burnt dark.
BRICK = """
float2 Size = float2(0.2032f, 0.0677f);
float Row = floor(UV.y / Size.y);
float2 At = float2(UV.x / Size.x + 0.5f * fmod(abs(Row), 2.0f), UV.y / Size.y);
float2 In = frac(At);
float Id = Bit.One(float2(floor(At.x), Row) + 0.5f), Id2 = Bit.One(float2(floor(At.x) + 91.0f, Row));
float Pixel = max(fwidth(UV.x), fwidth(UV.y));
float Clear = 1.0f - smoothstep(0.012f, 0.05f, Pixel);
float2 Edge = (0.5f - abs(In - 0.5f)) * Size;
float Wob = (Scan.g - 0.35f) * 0.004f;
float Joint = 1.0f - smoothstep(0.0040f - Pixel * 0.5f, 0.0072f + Pixel * 0.5f, min(Edge.x, Edge.y) + Wob);
float3 Paint = pow(max(Tint, 0.0f), 2.2f);
float Grain = dot(Scan, float3(0.3f, 0.59f, 0.11f)) / 0.17f;
float Far = Bit.Rough(UV * 0.35f), Old = Bit.Rough(UV * 0.13f + 11.0f), Runs = smoothstep(0.48f, 0.80f, Bit.Rough(float2(UV.x * 1.3f, UV.y * 0.12f + 20.0f)));
float3 Clay = Paint * lerp(1.0f, 0.80f + 0.38f * Id, Clear) * lerp(1.0f, clamp(Grain, 0.55f, 1.7f), 0.45f);
Clay = lerp(Clay, Clay * float3(0.68f, 0.65f, 0.68f), step(0.90f, Id2) * Clear);
Clay = lerp(Clay, Clay * float3(1.10f, 1.06f, 0.99f), step(Id2, 0.14f) * Clear);
float3 Mortar = lerp(float3(0.43f, 0.40f, 0.35f), Paint, 0.15f) * (0.8f + 0.35f * Scan.r);
float3 Base = lerp(Clay, Mortar, lerp(0.17f, Joint, Clear)) * (0.86f + 0.28f * Far) * (0.89f + 0.22f * Old);
// Age: dark where water runs, a pale bloom of lime here and there, earth thrown up from the ground.
Base *= 1.0f - 0.20f * Runs;
Base = lerp(Base, dot(Base, float3(0.3f, 0.59f, 0.11f)) * float3(1.27f, 1.17f, 1.05f), 0.20f * smoothstep(0.58f, 0.82f, Bit.Rough(UV * 0.55f + 50.0f)));
Base *= lerp(float3(1.0f, 1.0f, 1.0f), float3(0.74f, 0.68f, 0.56f), 0.65f * (1.0f - smoothstep(0.1f, 0.5f + 0.9f * Far, UV.y)));
float2 Lean = (Form.xy * 2.0f - 1.0f) * 0.7f;
float2 Slope = (In - 0.5f) * 2.0f;
Lean += float2(sign(Slope.x) * smoothstep(0.93f, 0.985f, abs(Slope.x)), sign(Slope.y) * smoothstep(0.80f, 0.95f, abs(Slope.y))) * 0.75f * Clear;
Lean += (float2(Id, Id2) - 0.5f) * 0.05f * Clear;
Normal = normalize(float3(Lean, 1.0f));
Roughness = lerp(0.82f, 0.95f, Joint);
Occlusion = 1.0f - 0.55f * Joint * Clear;
return saturate(Base);
"""
# The boards are real. Their grain, joints and the dirt that rain leaves are drawn.
SIDING = """
float3 Paint = pow(max(Tint, 0.0f), 2.2f);
float2 Wide = float2(fwidth(UV.x), fwidth(UV.y));
float Pixel = max(Wide.x, Wide.y), Clear = 1.0f - smoothstep(0.004f, 0.02f, Pixel);
float Rain = Bit.Rough(float2(UV.x * 1.7f, UV.y * 0.22f)), Sun = Bit.Rough(UV * 0.35f + 40.0f), Under = 0.0f;
// Rain throws earth up the wall, knee-high and thinning out above; dust runs down in streaks; no two boards bleach alike.
float Splash = 1.0f - smoothstep(0.15f, 0.75f + 1.1f * Bit.Rough(float2(UV.x * 0.8f, 5.0f)), UV.y), Spots = Bit.Rough(UV * 3.1f + 9.0f), Runs = smoothstep(0.50f, 0.80f, Bit.Rough(float2(UV.x * 3.3f, UV.y * 0.16f + 20.0f)));
Normal = float3(0.0f, 0.0f, 1.0f);
if (Kinds > 0.83f)
{
    // Lap siding.
    float Board = floor(UV.y / 0.108f + 0.0001f), At = UV.y - Board * 0.108f, Id = Bit.One(float2(Board, 3.0f)), Rows = 1.0f - smoothstep(0.030f, 0.075f, Wide.y);
    // Each board hangs over the one below it: a lip that looks to the ground, and its shadow, never thinner than a pixel and as much paler as it is wider.
    float Deep = max(0.012f, Wide.y * 1.2f), High = max(0.005f, Wide.y), Lip = (1.0f - smoothstep(High * 0.5f, High, At)) * (0.005f / High);
    Under = smoothstep(0.108f - Deep, 0.108f - Deep * 0.45f, At) * (0.012f / Deep);
    float Grain = Bit.Rough(float2(UV.x * 5.0f, UV.y * 160.0f) + Id * 17.0f);
    // Boards come 3.66 metres long.
    float Seam = abs(frac(UV.x / 3.66f + Id * 5.0f) - 0.5f) * 3.66f;
    Seam = (1.0f - smoothstep(0.001f, 0.003f + Wide.x, Seam)) * (1.0f - smoothstep(0.002f, 0.009f, Wide.x)) * Rows;
    float Piece = Bit.One(float2(floor(UV.x / 3.66f + Id * 5.0f + 0.5f), Board));
    Paint *= 1.0f + ((Id - 0.5f) * 0.05f + (Piece - 0.5f) * 0.07f) * Rows + (Grain - 0.5f) * 0.10f * Clear;
    Paint *= (1.0f - 0.30f * Seam) * lerp(0.925f, 1.0f - 0.74f * Under - 0.07f * smoothstep(0.055f, 0.108f, At) - 0.25f * Lip, Rows);
    Normal = normalize(float3(0.0f, (Grain - 0.5f) * 0.35f * Clear + (0.12f - 1.1f * Lip + (Bit.Rough(float2(UV.x * 0.9f, Board * 7.3f)) - 0.5f) * 0.24f) * Rows, 1.0f));
    Under *= Rows;
}
else if (Kinds > 0.5f)
{
    // Shakes, as they fill gables: split boards of uneven width whose ends don't quite line up.
    float Row = floor(UV.y / 0.178f), At = UV.y - Row * 0.178f, X = UV.x + Bit.One(float2(Row, 11.0f)) * 9.0f, Cell = floor(X / 0.15f);
    if (X < Cell * 0.15f + (Bit.One(float2(Cell, Row)) - 0.5f) * 0.09f) Cell -= 1.0f;
    else if (X > (Cell + 1.0f) * 0.15f + (Bit.One(float2(Cell + 1.0f, Row)) - 0.5f) * 0.09f) Cell += 1.0f;
    float Gap = min(X - Cell * 0.15f - (Bit.One(float2(Cell, Row)) - 0.5f) * 0.09f, (Cell + 1.0f) * 0.15f + (Bit.One(float2(Cell + 1.0f, Row)) - 0.5f) * 0.09f - X);
    float Id = Bit.One(float2(Cell, Row) + 0.37f), Rows = 1.0f - smoothstep(0.045f, 0.12f, Wide.y), Across = (1.0f - smoothstep(0.04f, 0.11f, Wide.x)) * Rows;
    float Up = At - 0.012f - 0.016f * Bit.One(float2(Cell + 5.0f, Row)), Deep = max(0.016f, Wide.y * 1.2f), Slit = max(0.005f, Wide.x);
    Under = Up < 0.0f ? saturate(1.0f + Up / Deep) * (0.016f / Deep) : 0.0f;
    float Joint = (1.0f - smoothstep(Slit * 0.5f, Slit, Gap)) * (0.005f / Slit), Grain = Bit.Rough(float2(UV.x * 170.0f, UV.y * 6.0f) + Id * 37.0f);
    Paint *= 1.0f + (Id - 0.5f) * 0.20f * Across + (Grain - 0.5f) * 0.28f * Clear;
    Paint *= lerp(0.88f, (1.0f - 0.72f * Under) * (1.0f - 0.60f * Joint * Across) * (0.93f + 0.07f * smoothstep(0.0f, 0.03f, Up)), Rows);
    Normal = normalize(float3((Grain - 0.5f) * 0.45f * Clear + (Id - 0.5f) * 0.08f * Across, 0.10f * Rows, 1.0f));
    Under *= Rows;
}
else
{
    // Wide boards standing upright, a batten over each joint.
    float In = frac(UV.x / 0.305f) * 0.305f - 0.1525f, Side = abs(In) - 0.025f, Fade = 1.0f - smoothstep(0.05f, 0.13f, Wide.x), Thin = max(0.006f, Wide.x);
    float Edge = (1.0f - smoothstep(Thin * 0.5f, Thin, abs(Side))) * (0.006f / Thin), Grain = Bit.Rough(float2(UV.x * 160.0f, UV.y * 5.0f) + floor(UV.x / 0.305f) * 7.0f);
    Under = Side > 0.0f ? (1.0f - smoothstep(0.0f, 0.016f + Wide.x, Side)) * (0.016f / (0.016f + Wide.x)) * Fade * 0.6f : 0.0f;
    Paint *= (1.0f + (Grain - 0.5f) * 0.10f * Clear) * (1.0f - 0.55f * Under);
    Normal = normalize(float3(sign(In) * Edge * 1.6f * Fade, (Grain - 0.5f) * 0.1f * Clear, 1.0f));
}
Paint *= 1.0f + (Sun - 0.5f) * 0.09f;
Paint *= lerp(float3(1.0f, 1.0f, 1.0f), float3(0.82f, 0.79f, 0.71f), saturate(0.22f * Rain + 0.10f * Runs));
Paint *= lerp(float3(1.0f, 1.0f, 1.0f), float3(0.66f, 0.60f, 0.48f), saturate(Splash * (0.25f + 0.75f * Spots)) * 0.75f);
Roughness = 0.52f + 0.18f * Rain;
Occlusion = 1.0f - 0.6f * Under;
return saturate(Paint);
"""
# Laminated shingles: courses of 14 centimetres, tabs of uneven width that throw a shadow, coarse grains. Seen at a slant a roof
# is fine in one direction only, so tabs and courses fade each by their own measure; what is left from afar are its blends and streaks.
SHINGLE = """
float Course = floor(UV.y / 0.143f), Up = frac(UV.y / 0.143f);
float Shift = Bit.One(float2(Course, 11.0f)) * 9.0f;
float X = UV.x + Shift, Cell = floor(X / 0.19f), Cut = (Bit.One(float2(Cell, Course)) - 0.5f) * 0.10f, Cut2 = (Bit.One(float2(Cell + 1.0f, Course)) - 0.5f) * 0.10f;
float InX = frac(X / 0.19f) * 0.19f;
if (InX < Cut) { Cell -= 1.0f; } else if (InX > 0.19f + Cut2) { Cell += 1.0f; }
float Tab = Bit.One(float2(Cell, Course) + 0.37f), High = step(0.45f, Bit.One(float2(Cell + 5.0f, Course + 2.0f)));
float2 Wide = float2(fwidth(UV.x), fwidth(UV.y));
float Pixel = max(Wide.x, Wide.y), Across = 1.0f - smoothstep(0.07f, 0.20f, Wide.x), Rows = 1.0f - smoothstep(0.05f, 0.13f, Wide.y), Clear = Across * Rows, Fine = 1.0f - smoothstep(0.002f, 0.010f, Pixel);
float3 Paint = pow(max(Tint, 0.0f), 2.2f);
// No shingle is white, and beside a wall in the sun every roof is dark: above a sixth the grains' own shade holds it down.
float Light = dot(Paint, float3(0.3f, 0.59f, 0.11f));
Paint *= 0.66f * min(1.0f, (0.17f + 0.22f * max(Light - 0.17f, 0.0f)) / max(Light, 0.01f));
// From the air roofs look bluer than they are: haze, and the sky on their shaded side.
Paint = lerp(dot(Paint, float3(0.3f, 0.59f, 0.11f)) * float3(1.04f, 1.0f, 0.95f), Paint, 0.45f);
float Grain = Bit.One(floor(UV / 0.0024f));
// A shadow is never thinner than a pixel, and as much paler as it is wider.
float Deep = max(0.085f, Wide.y / 0.143f), Butt = smoothstep(1.0f - Deep * 1.3f, 1.0f - Deep * 0.5f, Up) * (0.085f / Deep) * lerp(0.45f, 1.0f, High), Lap = (1.0f - High) * smoothstep(0.55f, 0.9f, Up);
float Streak = Bit.Rough(float2(UV.x * 0.9f, UV.y * 0.13f)), Patch = Bit.Rough(UV * 0.45f + 31.0f), Blend = Bit.Rough(float2(UV.x * 1.9f, UV.y * 2.6f) + 7.0f), Old = Bit.Rough(UV * 0.11f + 3.0f);
// Where a tab is smaller than three pixels, two, four or eight of them stand together as one, paler the more they are. So a roof stays shingles at any slant instead of turning into cloth.
float2 Fold = max(log2(Wide * 3.0f / float2(0.19f, 0.143f) + 0.0001f), 0.0f), Whole = floor(Fold), Rest = Fold - Whole;
float Many = 0.0f, Line = 0.0f;
for (int K = 0; K < 4; K++)
{
    float2 Lot = exp2(Whole + float2(K & 1, K >> 1)), Share = lerp(1.0f - Rest, Rest, float2(K & 1, K >> 1));
    float Here = floor(UV.y / (0.143f * Lot.y));
    Many += Share.x * Share.y * (Bit.One(float2(floor(UV.x / (0.19f * Lot.x) + Bit.One(float2(Here, 5.0f)) * 9.0f), Here) + 0.61f) - 0.5f);
    Line += Share.x * Share.y * (Bit.One(float2(Here, 23.0f)) - 0.5f);
}
Paint *= lerp(1.0f + Many * 1.05f * exp2(-0.20f * (Fold.x + Fold.y)) + Line * 0.50f * exp2(-0.20f * Fold.y), 1.0f, Clear);
// Each bundle is a blend: three or four shingles side by side come out darker, browner or paler than the next ones.
Paint *= lerp(1.0f, 0.74f + 0.50f * Tab, Clear) * lerp(1.0f, 0.70f + 0.60f * Grain, Fine);
Paint *= (0.78f + 0.44f * Blend) * (0.84f + 0.32f * Patch) * (0.84f + 0.32f * Old);
Paint = lerp(Paint, Paint * float3(1.18f, 1.05f, 0.90f), step(0.72f, frac(Tab * 7.3f)) * 0.55f * Clear);
Paint *= 1.0f - 0.80f * Butt * Rows - 0.24f * Lap * Clear;
// Rain washes the grains down: dark runs along the slope, as on every roof that is ten years old.
Paint *= 1.0f - 0.22f * smoothstep(0.52f, 0.78f, Streak);
float Side = (smoothstep(0.0f, 0.006f, abs(InX - Cut)) - 1.0f) * Clear;
Normal = normalize(float3(Side * 0.5f + (Tab - 0.5f) * 0.10f * Clear + (Grain - 0.5f) * 0.55f * Fine, -0.16f * Rows - Butt * 0.9f * Rows + (Bit.One(floor(UV / 0.0024f) + 9.0f) - 0.5f) * 0.55f * Fine, 1.0f));
Roughness = 0.93f;
Occlusion = 1.0f - 0.5f * Butt * Rows;
return saturate(Paint);
"""
SMOOTH = """
float3 Paint = pow(max(Tint, 0.0f), 2.2f);
float Dirt = Bit.Rough(UV * 1.3f), Pixel = max(fwidth(UV.x), fwidth(UV.y));
Paint *= 0.93f + 0.10f * Dirt;
Normal = normalize(float3((Form.xy * 2.0f - 1.0f) * 0.10f, 1.0f));
Roughness = 0.42f + 0.14f * Dirt;
Occlusion = 1.0f;
return saturate(Paint);
"""
STONY = """
float3 Paint = pow(max(Tint, 0.0f), 2.2f) * lerp(1.0f, clamp(dot(Scan, float3(0.3f, 0.59f, 0.11f)) / 0.14f, 0.5f, 1.8f), 0.55f);
float Dirt = Bit.Rough(UV * 0.8f);
Paint *= 0.80f + 0.35f * Dirt;
Normal = normalize(float3((Form.xy * 2.0f - 1.0f) * 0.8f, 1.0f));
Roughness = 0.88f;
Occlusion = 1.0f;
return saturate(Paint);
"""
# Kerbs, walks, drives and patios. The fourth number says how far the street is, 25 metres to the whole.
CONCRETE = """
float Pixel = max(fwidth(UV.x), fwidth(UV.y)), Clear = 1.0f - smoothstep(0.02f, 0.10f, Pixel), Off = Kinds * 25.0f;
float Kerb = step(24.8f, Off), Walk = step(0.25f, Off) * step(Off, 4.4f);
float Step = lerp(lerp(3.05f, 1.525f, Walk), 3.05f, Kerb);
float2 At = float2(abs(frac(UV.x / Step) - 0.5f) * Step, abs(frac(UV.y / 3.05f) - 0.5f) * 3.05f);
float2 Far = float2(Step, 3.05f) * 0.5f - float2(At.x, lerp(At.y, 0.0f, max(Walk, Kerb)));
float Line = 1.0f - smoothstep(0.004f, 0.009f + Pixel, min(Far.x, Far.y));
float Slab = Bit.One(floor(UV / Step) + 0.5f);
float3 Paint = float3(0.415f, 0.406f, 0.378f) * pow(max(Tint, 0.0f), 2.2f) * lerp(float3(1.0f, 1.0f, 1.0f), clamp(Wear, 0.45f, 1.5f), 0.65f);
float Spots = Bit.Rough(UV * 1.1f), Big = Bit.Rough(UV * 0.28f + 5.0f), Grain = dot(Scan, float3(0.3f, 0.59f, 0.11f)) / 0.12f;
Paint *= lerp(0.98f, 0.87f + 0.22f * Slab, Clear) * (0.80f + 0.30f * Spots) * (0.85f + 0.25f * Big) * lerp(1.0f, clamp(Grain, 0.5f, 1.6f), 0.30f);
float Broom = Bit.Soft(float2(UV.x * 6.0f, UV.y * 420.0f)) * (1.0f - smoothstep(0.0008f, 0.004f, Pixel));
Paint *= 1.0f - 0.10f * Broom;
// Years of rain: darker beside the joints, where the dirt stays, gray bloom in patches of its own, and small pits close up.
float Rim = exp(-min(Far.x, Far.y) / 0.09f) * (0.4f + 1.2f * Spots), Bloom = smoothstep(0.50f, 0.74f, Bit.Rough(UV * 2.9f + 31.0f)) * smoothstep(0.38f, 0.62f, Bit.Rough(UV * 0.55f + 9.0f));
Paint *= lerp(float3(1.0f, 1.0f, 1.0f), float3(0.80f, 0.79f, 0.76f), saturate(0.75f * Rim + 0.95f * Bloom) * Clear);
Paint *= 1.0f - 0.30f * smoothstep(0.62f, 0.76f, Bit.Rough(UV * 74.0f)) * (1.0f - smoothstep(0.004f, 0.014f, Pixel));
Paint *= 1.0f - 0.62f * Line * Clear;
Normal = normalize(float3((Form.xy * 2.0f - 1.0f) * 0.45f + float2(0.0f, (Broom - 0.5f) * 0.25f), 1.0f));
Roughness = 0.86f;
Occlusion = 1.0f - 0.5f * Line * Clear;
return saturate(Paint);
"""
ASPHALT = """
float Pixel = max(fwidth(UV.x), fwidth(UV.y)), Fine = 1.0f - smoothstep(0.003f, 0.02f, Pixel), Mid = 1.0f - smoothstep(0.02f, 0.15f, Pixel);
float Grain = dot(Scan, float3(0.3f, 0.59f, 0.11f)) / 0.046f;
float Tone = clamp(dot(Wear, float3(0.3f, 0.59f, 0.11f)), 0.2f, 1.4f);
Tone = lerp(1.0f, Tone, 0.80f);
// Pale with age, as the photo from above shows the streets between the homes; a motorway and a car park come out half as bright from their own tone.
float3 Paint = float3(0.126f, 0.134f, 0.146f) * Tone * lerp(float3(1.0f, 1.0f, 1.0f), Wear / max(Tone, 0.1f), 0.15f);
Paint *= lerp(1.0f, clamp(Grain, 0.35f, 2.2f), 0.55f * Fine + 0.12f);
// Years of sun, oil and wear: broad clouds, blotches as large as a car's shadow, and the stones that show between the tar.
Paint *= (0.80f + 0.40f * Bit.Rough(UV * 0.42f)) * lerp(1.0f, 0.82f + 0.36f * Bit.Rough(UV * 3.1f + 17.0f), Mid) * lerp(1.0f, 0.70f + 0.60f * Bit.Rough(UV * 46.0f), 0.8f * Fine);
Paint *= 1.0f - 0.35f * smoothstep(0.66f, 0.80f, Bit.Rough(UV * 0.9f + 63.0f));
// Light and dark stones in the tar. Looked at from a man's height a street is fine across and coarse along, so the speckles are as large as two
// pixels in each direction by itself, and paler the more stones they stand for: from three meters on it would be a smooth cloth otherwise.
float2 Wide = max(float2(fwidth(UV.x), fwidth(UV.y)) * 2.0f, 0.006f);
Paint *= 1.0f + (Bit.Speck(UV, Wide, 0.006f) - 0.5f) * 0.9f / (1.0f + sqrt(Wide.x * Wide.y) * 14.0f);
// Cracks wander along the edges of large cells; older ones are filled with tar.
float2 W = UV + (float2(Bit.Rough(UV * 1.3f), Bit.Rough(UV * 1.3f + 40.0f)) - 0.5f) * 1.1f;
float2 Cell = floor(W / 4.7f), In = frac(W / 4.7f);
float Near = 9.0f, Next = 9.0f;
for (int Y = -1; Y <= 1; Y++) for (int X = -1; X <= 1; X++)
{
    float2 C = float2(X, Y), P = C + float2(Bit.One(Cell + C), Bit.One(Cell + C + 57.0f)) - In;
    float D = dot(P, P);
    if (D < Near) { Next = Near; Near = D; } else if (D < Next) { Next = D; }
}
float Gap = (sqrt(Next) - sqrt(Near)) * 4.7f, Some = smoothstep(0.42f, 0.62f, Bit.Rough(UV * 0.11f + 90.0f));
float Crack = (1.0f - smoothstep(0.004f, 0.012f + Pixel, Gap)) * Some * Mid, Tar = (1.0f - smoothstep(0.03f, 0.05f + Pixel, Gap)) * Some * step(0.55f, Bit.Soft(UV * 0.09f)) * Mid;
Paint = lerp(Paint, float3(0.022f, 0.022f, 0.024f), max(Crack * 0.75f, Tar * 0.7f));
Normal = normalize(float3((Form.xy * 2.0f - 1.0f) * 0.75f * Fine * (1.0f - Tar), 1.0f));
Roughness = lerp(0.88f, 0.55f, Tar);
Occlusion = 1.0f;
return saturate(Paint);
"""
# Lawn, long grass, flower beds with bark, the floor of a wood. Blades of grass stand on it close to the player.
SOIL = """
float Pixel = max(fwidth(UV.x), fwidth(UV.y)), Fine = 1.0f - smoothstep(0.01f, 0.06f, Pixel), Mid = 1.0f - smoothstep(0.08f, 0.6f, Pixel), Near = 1.0f - smoothstep(0.02f, 0.14f, Pixel);
float2 Turned = float2(UV.x * 0.80f + UV.y * 0.60f, UV.y * 0.80f - UV.x * 0.60f);
float Big = Bit.Rough(UV * 0.09f), Some = Bit.Rough(Turned * 0.8f + 11.0f), Small = lerp(0.5f, Bit.Rough(Turned * 7.0f), Near), Hair = Bit.Rough(float2(UV.x * 60.0f, UV.y * 22.0f));
float3 Photo = clamp(Wear, 0.45f, 1.7f);
float Light = dot(Photo, float3(0.3f, 0.59f, 0.11f)), Lush = saturate((Photo.g / max(Photo.r, 0.05f) - 0.96f) * 5.0f);
float3 Lawn = lerp(float3(0.086f, 0.118f, 0.040f), float3(0.040f, 0.079f, 0.023f), saturate(0.50f + 0.60f * Lush + (Big - 0.5f) * 0.6f));
Lawn *= lerp(1.0f, Light, 0.45f) * (0.80f + 0.40f * Some) * lerp(1.0f, 0.55f + 0.9f * Small, 0.55f * Mid) * lerp(1.0f, 0.35f + 1.3f * Hair, 0.8f * Fine);
float3 Long = lerp(float3(0.112f, 0.116f, 0.044f), float3(0.066f, 0.092f, 0.027f), Big) * (0.6f + 0.8f * Small) * lerp(1.0f, Light, 0.4f);
// Tufts and the dark between them, two pixels large at any distance like the stones of a street: a lawn without them is a carpet.
float2 Foot = max(float2(fwidth(Turned.x), fwidth(Turned.y)) * 2.0f, 0.014f);
float Tufts = 1.0f + (Bit.Speck(Turned, Foot, 0.014f) - 0.5f) * 1.25f / (1.0f + sqrt(Foot.x * Foot.y) * 5.0f);
Lawn *= Tufts;
// Between blades of grass one looks into shade, not at a sunlit floor. Blades stand 50 metres around the player. Lumen takes its pictures of the ground from a depth of one.
float Away = Parameters.ScreenPosition.w;
Lawn *= 1.0f - (Away > 60.0f ? 0.42f * (1.0f - smoothstep(1000.0f, 4500.0f, Away)) : 0.0f);
Long *= Tufts;
// Grass in a photo is far less green than one remembers it: the same step as in the blades (GRASS), or they stand on the lawn like a stain.
float GreyLawn = dot(Lawn, float3(0.3f, 0.59f, 0.11f)), GreyLong = dot(Long, float3(0.3f, 0.59f, 0.11f));
Lawn = lerp(float3(GreyLawn, GreyLawn, GreyLawn), Lawn, 0.82f) * float3(1.08f, 0.97f, 0.88f);
Long = lerp(float3(GreyLong, GreyLong, GreyLong), Long, 0.82f) * float3(1.08f, 0.97f, 0.88f);
float3 Earth = Scan * float3(0.62f, 0.58f, 0.52f);
float3 Bark = float3(0.054f, 0.039f, 0.027f) * (0.45f + 1.3f * Bit.Rough(float2(UV.x * 34.0f, UV.y * 13.0f))) * (0.8f + 0.4f * Some);
float Edge = (Small - 0.5f) * 0.35f;
float3 Mask = smoothstep(0.38f, 0.62f, Kind + Edge);
// Damp soil under trees, moss where it is light, and last year's leaves, three layers of them.
float3 Litter = lerp(float3(0.052f, 0.037f, 0.021f), float3(0.030f, 0.046f, 0.015f), saturate(Some * 2.2f - 1.0f) * 0.75f) * (0.45f + 1.1f * Small) * (0.75f + 0.5f * Big);
if (Mask.b > 0.01f && Near > 0.01f)
{
	for (int Layer = 0; Layer < 3; Layer++)
	{
		float2 Q = (Layer == 1 ? Turned : Layer == 2 ? float2(-Turned.y, Turned.x) : UV) * (9.0f - 1.7f * Layer) + 17.3f * Layer, C = floor(Q) + 0.5f;
		float Luck = Bit.One(C), Luck2 = Bit.One(C + float2(31.0f, 7.0f)), Turn = Luck2 * 6.283f;
		float2 In = frac(Q) - 0.5f - (float2(Luck, Luck2) - 0.5f) * 0.36f;
		In = float2(In.x * cos(Turn) + In.y * sin(Turn), In.y * cos(Turn) - In.x * sin(Turn));
		// Pointed at both ends, curled a little, half in the soil.
		float Along = In.x / 0.42f, Wide = (0.11f + 0.06f * Luck) * (1.0f - Along * Along), Off = In.y + 0.10f * (Luck - 0.5f) * (1.0f - Along * Along);
		float3 Dead = lerp(float3(0.046f, 0.030f, 0.017f), float3(0.098f, 0.058f, 0.027f), frac(Luck * 7.0f));
		Dead = lerp(Dead, float3(0.120f, 0.086f, 0.044f), step(0.90f, frac(Luck2 * 5.0f))) * (0.80f + 0.35f * saturate(Off / max(Wide, 0.01f) + 0.5f));
		Litter = lerp(Litter, Dead * (0.6f + 0.8f * Small), step(abs(Along), 1.0f) * (1.0f - smoothstep(0.7f, 1.0f, abs(Off) / max(Wide, 0.001f))) * step(0.22f, frac(Luck * 13.0f)) * Near * 0.85f);
	}
}
float Crop = min(Mask.r, Mask.g); // long grass and bark at once stands for a crop, in rows
Mask.rg -= Crop;
float3 Leaf = lerp(float3(0.026f, 0.056f, 0.012f), float3(0.070f, 0.122f, 0.028f), saturate(0.5f + (Light - 1.0f) * 1.25f)) * (0.84f + 0.32f * Some) * lerp(1.0f, 0.45f + 1.1f * Small, 0.7f * Mid);
float3 Base = lerp(Lawn, Long, Mask.g);
Base = lerp(Base, Litter, Mask.b);
Base = lerp(Base, Bark, Mask.r);
Base = lerp(Base, Earth, saturate((Light - 1.25f) * 2.5f) * 0.5f * (1.0f - Mask.r) * (1.0f - Mask.b) * (1.0f - Crop) * (1.0f - Mask.g));
Base = lerp(Base, Leaf, Crop);
Normal = normalize(float3((Form.xy * 2.0f - 1.0f) * lerp(0.35f, 1.0f, Mask.r) * Mid, 1.0f));
Roughness = 0.95f;
Occlusion = lerp(1.0f, 0.70f + 0.5f * Small, 0.6f * Fine);
return saturate(Base);
"""
# A blade: Tint is its own tone, whether it is dry, and its height. The copy brings the tone of the ground below it (tones() in tools/showcase/assemble.py).
GRASS = """
float3 Green = lerp(float3(0.040f, 0.080f, 0.022f), float3(0.104f, 0.160f, 0.050f), Tint.b * Tint.b);
float3 Dry = float3(0.230f, 0.185f, 0.085f);
float3 Base = lerp(Green, Dry, Tint.g * 0.8f) * (Tint.r * 1.25f) * clamp(float3(Red, Green1, Blue), 0.3f, 2.0f);
float Grey = dot(Base, float3(0.3f, 0.59f, 0.11f));
Base = lerp(float3(Grey, Grey, Grey), Base, 0.82f) * float3(1.08f, 0.97f, 0.88f);
Normal = float3(0.0f, 0.0f, 1.0f);
Roughness = 0.55f;
Occlusion = 0.25f + 0.75f * Kinds;
Glow = saturate(Base * float3(0.62f, 0.68f, 0.38f));
return saturate(Base);
"""
# Tint: the leaf's own tone, how far out in the crown it hangs, how high. Kinds: which tree, in sixteenths. Each copy brings a tone and a number of its own.
LEAVES = """
float Which = floor(Kinds * 16.0f);
float3 Dark = float3(0.034f, 0.072f, 0.016f), Pale = float3(0.095f, 0.165f, 0.034f);
if (Which < 0.5f) { Dark = float3(0.030f, 0.070f, 0.015f); Pale = float3(0.085f, 0.155f, 0.030f); }
else if (Which < 1.5f) { Dark = float3(0.036f, 0.074f, 0.016f); Pale = float3(0.110f, 0.172f, 0.036f); }
else if (Which < 2.5f) { Dark = float3(0.032f, 0.064f, 0.017f); Pale = float3(0.088f, 0.142f, 0.034f); }
else if (Which < 3.5f) { Dark = float3(0.055f, 0.095f, 0.018f); Pale = float3(0.150f, 0.210f, 0.040f); }
else if (Which < 4.5f) { Dark = float3(0.026f, 0.056f, 0.014f); Pale = float3(0.080f, 0.135f, 0.030f); }
else if (Which < 5.5f) { Dark = lerp(Dark, float3(0.040f, 0.014f, 0.018f), step(0.6f, Red)); Pale = lerp(Pale, float3(0.105f, 0.035f, 0.040f), step(0.6f, Red)); }
else if (Which < 6.5f) { Dark = lerp(float3(0.017f, 0.040f, 0.018f), float3(0.030f, 0.050f, 0.042f), step(0.65f, Red)); Pale = lerp(float3(0.045f, 0.085f, 0.032f), float3(0.095f, 0.135f, 0.115f), step(0.65f, Red)); }
else if (Which < 7.5f) { Dark = float3(0.026f, 0.050f, 0.020f); Pale = float3(0.070f, 0.110f, 0.042f); }
else if (Which < 9.5f) { Dark = float3(0.020f, 0.046f, 0.012f); Pale = float3(0.060f, 0.115f, 0.026f); }
else if (Which > 11.5f && Which < 12.5f) { Dark = float3(0.034f, 0.011f, 0.016f); Pale = float3(0.098f, 0.032f, 0.036f); }
else if (Which > 12.5f) { Dark = float3(0.026f, 0.066f, 0.020f); Pale = float3(0.090f, 0.165f, 0.050f); }
float Turn = frac(Red * 7.7f) - 0.5f;
float3 Base = lerp(Dark, Pale, saturate(Tint.r * 0.55f + Tint.g * Tint.g * 0.5f)) * clamp(Tone, 0.5f, 1.5f);
Base *= float3(1.0f + 0.5f * Turn, 1.0f + 0.06f * Turn, 1.0f - 0.45f * Turn);
Base *= float3(0.93f, 0.88f, 1.50f); // leaves in the sun are olive in every photo, never neon
// Up close a leaf has a rib, veins that leave it at a slant, a fine net between them, and a few marks of the summer.
float Broad = 1.0f - step(5.5f, Which) * step(Which, 6.5f), Pixel = max(fwidth(UV.x), fwidth(UV.y)), Clear = (1.0f - smoothstep(0.015f, 0.10f, Pixel)) * Broad;
float Out = abs(UV.x - 0.5f), Rib = 1.0f - smoothstep(0.004f, 0.030f, Out);
float Side = abs(frac(UV.y * 6.0f - Out * 5.0f + Tint.r * 3.0f) - 0.5f), Vein = (1.0f - smoothstep(0.02f, 0.12f, Side)) * (1.0f - smoothstep(0.25f, 0.5f, Out));
float Net = Bit.Rough(UV * 30.0f + Tint.r * 70.0f), Mark = smoothstep(0.70f, 0.80f, Bit.Rough(UV * 5.0f + Tint.r * 130.0f));
Base *= lerp(1.0f, (0.62f + 0.34f * Net + 0.55f * smoothstep(0.05f, 0.45f, Side)) * (1.0f - 0.25f * smoothstep(0.30f, 0.5f, Out)), Clear);
Base = lerp(Base, Base * float3(1.9f, 1.55f, 1.5f) + 0.006f, max(Rib, 0.6f * Vein) * Clear);
Base = lerp(Base, float3(0.110f, 0.085f, 0.030f), Mark * 0.45f * Clear * step(0.72f, Tint.r));
// The corners lean with the crown, so that it has one round shade. Each leaf still hangs its own way and is a little hollow, or a tree close by is a wall of one green.
float2 Own = float2(frac(Tint.r * 37.3f), frac(Tint.r * 91.7f)) - 0.5f;
Base *= 0.80f + 0.40f * frac(Tint.r * 53.1f);
Normal = normalize(float3(Own * 1.1f + float2(UV.x - 0.5f, UV.y - 0.6f) * float2(0.9f, 0.35f) * Broad, 1.0f));
Roughness = lerp(0.42f, 0.62f, Tint.r);
Occlusion = lerp(0.30f, 1.0f, saturate(Tint.g * 1.15f));
Glow = saturate(Base * float3(0.90f, 1.02f, 0.46f));
return saturate(Base);
"""
# Wind, near the player only. Stand: where the corner is in its own model, in centimetres. Gusts run over the lawn: each tuft brings along how far downwind it stands.
SWAY = """
float Gust = 0.55f * sin(Gone * 0.7f - Seconds * 1.7f) + 0.3f * sin(Gone * 1.9f - Seconds * 3.1f) + 0.25f * sin(Seconds * 6.3f + Tint.r * 40.0f);
return float3(0.86f, 0.51f, 0.0f) * (0.35f + Gust) * Kinds * min(max(Stand.z, 0.0f) * 0.16f, 6.0f);
"""
RUSTLE = """
float Own = Red * 40.0f, Far = 0.35f + 0.65f * Tint.g;
float Gust = 0.6f * sin(Seconds * 0.83f + Own) + 0.4f * sin(Seconds * 1.9f + Own * 1.7f + Stand.z * 0.004f);
float3 Move = float3(0.86f, 0.51f, 0.0f) * (0.4f + Gust) * lerp(0.6f, 3.4f, saturate(Stand.z / 1100.0f)) * Far;
float Beat = Seconds * 7.0f + Tint.r * 90.0f;
return Move + float3(sin(Beat), sin(Beat * 0.83f + 1.0f), sin(Beat * 1.21f + 2.0f)) * 0.55f * Far * (0.6f + 0.4f * Gust);
"""
BARK = """
float Pixel = max(fwidth(UV.x), fwidth(UV.y)), Clear = 1.0f - smoothstep(0.006f, 0.05f, Pixel), Close = 1.0f - smoothstep(0.0015f, 0.008f, Pixel);
// Plates with cracks between them: the cracks follow where a stretched noise passes its middle.
float2 W = UV + (float2(Bit.Soft(UV * float2(9.0f, 4.0f)), Bit.Soft(UV * float2(8.0f, 3.0f) + 20.0f)) - 0.5f) * float2(0.022f, 0.10f);
float2 At = W * float2(52.0f, 6.5f), Step = float2(0.14f, 0.06f);
float Here = abs(Bit.Rough(At) - 0.5f), Right = abs(Bit.Rough(At + float2(Step.x, 0.0f)) - 0.5f), Up = abs(Bit.Rough(At + float2(0.0f, Step.y)) - 0.5f);
float Plate = smoothstep(0.0f, 0.11f, Here), PlateR = smoothstep(0.0f, 0.11f, Right), PlateU = smoothstep(0.0f, 0.11f, Up);
float Flakes = Bit.Rough(UV * float2(120.0f, 34.0f)), Dust = Bit.Rough(UV * float2(330.0f, 210.0f)), Moss = Bit.Rough(UV * 1.6f), Old = Bit.Rough(UV * float2(3.0f, 0.9f) + 9.0f);
float3 Paint = pow(max(Tint, 0.0f), 2.2f) * float3(0.80f, 0.79f, 0.82f) * (0.78f + 0.44f * Old);
Paint *= lerp(0.80f, lerp(0.26f, 1.16f, Plate), Clear) * lerp(1.0f, 0.62f + 0.76f * Flakes, Clear) * lerp(1.0f, 0.75f + 0.5f * Dust, Close);
Paint = lerp(Paint, Paint * float3(0.80f, 1.05f, 0.62f), smoothstep(0.5f, 0.75f, Moss) * 0.6f);
Normal = normalize(float3(float2(Plate - PlateR, PlateU - Plate) * 1.5f * Clear + (Flakes - 0.5f) * float2(0.5f, 0.2f) * Clear, 1.0f));
Roughness = 0.94f;
Occlusion = lerp(0.9f, 0.40f + 0.60f * Plate, Clear);
return saturate(Paint);
"""
# Boards of a fence: the grain runs up, rain greys them from the top, the foot stays damp.
WOOD = """
float Pixel = max(fwidth(UV.x), fwidth(UV.y)), Clear = 1.0f - smoothstep(0.004f, 0.02f, Pixel);
float Grain = Bit.Rough(float2(UV.x * 95.0f + Bit.Soft(UV * float2(9.0f, 1.3f)) * 6.0f, UV.y * 3.1f) + Kinds * 90.0f), Age = Bit.Rough(float2(UV.x * 2.3f, UV.y * 0.7f) + Kinds * 31.0f);
float3 Paint = pow(max(Tint, 0.0f), 2.2f);
float Grey = dot(Paint, float3(0.3f, 0.59f, 0.11f));
Paint = lerp(Paint, Grey * float3(1.25f, 1.22f, 1.16f), saturate(0.25f + 0.75f * Age));
Paint *= lerp(1.0f, 0.62f + 0.75f * Grain, Clear) * (0.80f + 0.4f * Age);
Paint *= lerp(0.62f, 1.0f, smoothstep(0.0f, 0.35f, UV.y));
Normal = normalize(float3((Grain - 0.5f) * 0.55f * Clear, 0.0f, 1.0f));
Roughness = 0.84f;
Occlusion = 1.0f;
return saturate(Paint);
"""
# A room behind each pane, found by following the line of sight. Tint: a number for the room, how far the blind is down, and the pane's size by four metres.
GLASS = """
// A window of the shared set hears from its house which room it has and how far its blind is down: that covers the upper half first, then the lower one. Lights in front doors and garage doors have neither blind nor curtain.
float Id = Seed < 0.0f ? Tint.r : Seed, Blind = Seed < 0.0f || Tint.g < 0.125f ? (Seed < 0.0f ? Tint.g : Down) : Tint.g < 0.375f ? saturate(Down * 2.0f) : Tint.g < 0.625f ? saturate(Down * 2.0f - 1.0f) : 0.0f;
float2 Size = max(float2(Tint.b, Kinds) * 4.0f, 0.15f), P = UV - Size * 0.5f;
float3 Ray = normalize(-Look);
float Ahead = max(-Ray.z, 0.06f);
float2 Into = Ray.xy / Ahead, Near = P + Into * 0.09f;
float Pixel = max(fwidth(UV.x), fwidth(UV.y));
float Cloth = 0.0f, Kind = frac(Id * 7.31f), Pull = frac(Id * 23.7f);
float3 Fabric = lerp(float3(0.62f, 0.60f, 0.54f), float3(0.40f, 0.34f, 0.27f), step(0.72f, frac(Id * 3.7f)));
if (Blind > 0.01f && Kind < 0.62f)
{
    Cloth = step(Size.y * (0.5f - Blind), Near.y);
    Fabric *= 0.62f + 0.38f * lerp(frac(Near.y / 0.05f), 0.5f, smoothstep(0.008f, 0.03f, Pixel));
}
else if (Kind < 0.92f && (Seed < 0.0f || Tint.g < 0.625f))
{
    Cloth = smoothstep(-0.012f, 0.012f, abs(Near.x) - Size.x * (0.24f + 0.22f * Pull));
    Fabric *= 0.72f + 0.28f * sin(Near.x * 70.0f + sin(Near.y * 3.0f)) * (1.0f - smoothstep(0.015f, 0.05f, Pixel));
}
float2 Wall = float2(1.9f, Into.y > 0.0f ? 0.7f : 1.1f) + Size * 0.5f;
float2 Reach = (sign(Into) * Wall - P) / (sign(Into) * max(abs(Into), 0.001f));
float Deep = min(3.6f, min(Reach.x, Reach.y));
float3 Room = Reach.y <= Deep + 0.001f ? (Into.y > 0.0f ? float3(0.40f, 0.39f, 0.36f) : float3(0.16f, 0.095f, 0.055f)) : lerp(float3(0.36f, 0.32f, 0.25f), float3(0.24f, 0.28f, 0.29f), step(0.6f, frac(Id * 41.0f)));
float2 There = P + Into * Deep;
Room *= 1.0f - 0.55f * step(abs(There.x - (Pull - 0.5f) * 1.6f), 0.55f) * step(There.y, -0.1f) * step(3.5f, Deep);
Room *= lerp(0.34f, 0.045f, smoothstep(0.1f, 2.8f, Deep));
// Old panes are never quite flat.
Normal = normalize(float3((float2(Bit.Soft(UV * 1.7f + Id * 50.0f), Bit.Soft(UV * 1.7f + 20.0f + Id * 50.0f)) - 0.5f) * 0.012f, 1.0f));
Roughness = 0.03f;
Occlusion = 1.0f;
return saturate(lerp(Room, Fabric * 0.42f, Cloth));
"""
WATER = """
float2 Slope = float2(0.0f, 0.0f);
float Lost = 0.0f, Pixel = max(max(fwidth(UV.x), fwidth(UV.y)), 0.001f), Angle = 0.4f, Long = 0.28f, Calm = 0.35f + 0.65f * Bit.Rough(UV * 0.03f + Seconds * 0.01f);
for (int Row = 0; Row < 8; Row++)
{
    float2 Way = float2(cos(Angle), sin(Angle));
    float Turn = 6.2832f / Long, Phase = dot(UV, Way) * Turn - sqrt(9.81f * Turn) * Seconds + float(Row) * 1.7f;
    Phase += 0.9f * sin(dot(UV, float2(-Way.y, Way.x)) * Turn * 0.37f + float(Row) * 2.1f);
    float Steep = 0.030f * Calm * Size, Clear = 1.0f - smoothstep(0.15f, 0.5f, Pixel / Long);
    Slope += Way * cos(Phase) * Steep * Clear;
    Lost += Steep * Steep * 0.5f * (1.0f - Clear);
    Angle += 2.399f;
    Long *= 1.45f;
}
Roughness = clamp(0.03f + sqrt(Lost) * 1.6f, 0.03f, 0.30f);
Normal = normalize(float3(-Slope, 1.0f));
Occlusion = 1.0f;
return Deep;
"""
# Cars. The copy brings its paint. The first eight are models whose details have pictures; the rest are painted with pictures all over.
CARPAINT = """
Normal = float3(0.0f, 0.0f, 1.0f);
Roughness = 0.42f;
Occlusion = 1.0f;
Coat = smoothstep(0.12f, 0.45f, Kinds);
CoatRough = 0.05f;
return saturate(pow(max(Tint + float3(Red, Green1, Blue) * Kinds, 0.0f), 2.2f) * 0.86f);
"""
CARSKIN = """
Normal = normalize(float3(Shape.xy * 2.0f - 1.004f, 1.0f));
Roughness = clamp(Shape.z, 0.08f, 1.0f);
Occlusion = Tint.r;
Metal = Sheen.r;
return saturate(Skin);
"""
CARPANEL = """
Normal = float3(0.0f, 0.0f, 1.0f);
Roughness = clamp(Shape.z, 0.10f, 1.0f);
Occlusion = Tint.r;
Metal = Shape.x;
Coat = smoothstep(0.12f, 0.45f, Sheen.r);
CoatRough = 0.05f;
return saturate(pow(max(pow(max(Skin, 0.0f), 0.4545f) + float3(Red, Green1, Blue) * Sheen.r, 0.0f), 2.2f) * 0.86f);
"""
# Nanite draws nothing that can be looked through, so the material works out what stands behind the pane: seats, the edge of the
# doors, the light from the windows across. The corners of the model say which cabin it is, or that the pane covers a lamp.
CARGLASS = """
Normal = float3(0.0f, 0.0f, 1.0f);
Roughness = 0.03f;
Occlusion = 1.0f;
if (Kinds < 0.75f)
{
    float Wide = max(Tint.b * 8.0f, 0.5f), Lamps = clamp(floor(Wide + 0.3f), 1.0f, 3.0f), Soft = max(fwidth(Tint.g), 0.01f) * 1.5f;
    float2 At = float2(frac(Tint.r * Lamps * 0.999f) - 0.5f, Tint.g - 0.5f) * float2(Wide / Lamps, 1.0f);
    float Far = length(At);
    if (Kinds > 0.25f)
    {
        // Looked into through clear plastic: a dark housing, a chrome bowl that has sky above and ground below, a small dark lens in a thin bright ring.
        float Ring = 1.0f - smoothstep(0.018f, 0.018f + Soft, abs(Far - 0.19f));
        float3 Bowl = lerp(0.09f, 0.34f, smoothstep(-0.25f, 0.30f, At.y + 0.25f * At.x)) * lerp(0.75f, 1.15f, frac(atan2(At.y, At.x) * 1.9099f)).xxx;
        Bowl = lerp(Bowl, 0.035f, smoothstep(0.36f - Soft, 0.36f + Soft, Far));
        Bowl = lerp(float3(0.045f, 0.05f, 0.06f) + 0.10f * saturate(At.y * 6.0f), Bowl, smoothstep(0.17f - Soft, 0.17f + Soft, Far));
        return lerp(Bowl, 0.45f, Ring * 0.8f);
    }
    float Ribs = lerp(0.75f + 0.25f * sin(Tint.g * 50.0f), 0.75f, saturate(Soft * 8.0f));
    return lerp(float3(0.30f, 0.010f, 0.008f), float3(0.42f, 0.40f, 0.38f), smoothstep(-Soft, Soft, 0.10f - abs(Tint.g - 0.42f)) * step(Wide, 4.0f) * 0.7f) * Ribs;
}
float Sill = Tint.r * 2.0f, Roof = Tint.g * 2.0f - 0.07f, Half = Tint.b * 2.0f - 0.03f;
float3 From = Stand * 0.01f, Ray = -normalize(Look);
Ray = (step(0.0f, Ray) * 2.0f - 1.0f) * max(abs(Ray), 0.0005f);
From.y = clamp(From.y, -Half, Half);
float Side = ((Ray.y > 0.0f ? Half : -Half) - From.y) / Ray.y, Lid = ((Ray.z > 0.0f ? Roof : Sill - 0.30f) - From.z) / Ray.z, Dash = From.x > 0.2f ? (Sill - 0.03f - From.z) / min(Ray.z, -0.0005f) : 99.0f, Deep = max(min(min(Side, Lid), 2.9f), 0.0f);
float3 There = From + Ray * Deep, Seen = float3(0.022f, 0.021f, 0.020f);
// The windows across, with their posts, and the one at the far end.
bool Across = Side <= Lid;
float Up = smoothstep(-0.01f, 0.01f, There.z - Sill - 0.02f) * smoothstep(-0.01f, 0.01f, Roof - 0.06f - There.z);
if (Across || Deep > 2.8f) Seen = lerp(Seen, lerp(float3(0.13f, 0.14f, 0.12f), float3(0.24f, 0.27f, 0.29f), smoothstep(Sill, Roof, There.z)), Up * (Across ? step(0.05f, abs(There.x + 0.235f)) * step(0.05f, abs(There.x + 1.0f)) * step(abs(There.x + 0.3f), 1.15f) : 1.0f));
else if (Ray.z > 0.0f) Seen = float3(0.075f, 0.072f, 0.066f);
if (Dash > 0.0f && Dash < Deep && From.x + Ray.x * Dash > 0.42f) { Seen = float3(0.035f, 0.034f, 0.033f); Deep = Dash; }
for (int Row = 0; Row < 2; Row++) for (int Part = 0; Part < 4; Part++)
{
    bool Head = Part > 1;
    float3 Middle = float3(Row == 0 ? -0.12f : -1.02f, (Part % 2 == 0 ? 0.5f : -0.5f) * Half * 1.06f, Sill + (Head ? 0.19f : -0.12f)), Size = Head ? float3(0.05f, 0.125f, 0.085f) : float3(0.07f, 0.235f, 0.20f);
    Middle.x -= (From.z + Ray.z * 0.8f - Sill) * 0.12f;
    float3 In = (Middle - From) / Ray, Out = abs(Size / Ray), First = In - Out, Last = In + Out;
    float Near = max(First.x, max(First.y, First.z)), Gone = min(Last.x, min(Last.y, Last.z));
    // Upholstery has round corners and is lighter where the light falls on it from above.
    float3 Hit = From + Ray * Near - Middle;
    float Round = Head ? 0.065f : 0.09f, Corner = length(max(abs(Hit.yz) - Size.yz + Round, 0.0f)) / Round;
    if (Near < Gone && Near > 0.0f && Near < Deep && Corner < 1.0f)
    {
        Deep = Near;
        Seen = float3(0.036f, 0.034f, 0.031f) * (0.45f + 0.85f * saturate(Hit.z / Size.z * 0.5f + 0.5f)) * (1.0f - 0.45f * Corner * Corner) * (Near == First.x ? 1.0f : 0.7f);
    }
}
return Seen * 0.85f;
"""
CARS = (("sedan", "muscle", "coupe", "compact", "suv", "electric"), ("pickup", "minivan", "wagon", "hatchback", "offroad"))


def texture(folder, name, kind, colour, to=f"{HOME}/Pictures"):
    task = unreal.AssetImportTask()
    for key, value in (("filename", str(folder / f"{name}.{kind}")), ("destination_path", to), ("destination_name", name), ("automated", True), ("replace_existing", True), ("save", False)):
        task.set_editor_property(key, value)
    unreal.AssetToolsHelpers.get_asset_tools().import_asset_tasks([task])
    found = unreal.load_asset(f"{to}/{name}")
    if not found:
        raise RuntimeError(f"{name}.{kind} could not be imported")
    found.set_editor_property("srgb", colour)
    found.set_editor_property("compression_settings", unreal.TextureCompressionSettings.TC_DEFAULT if colour else unreal.TextureCompressionSettings.TC_BC7)
    unreal.EditorAssetLibrary.save_loaded_asset(found)
    return found


def instance(folder, name, of, pictures):
    path = f"{folder}/{name}"
    one = unreal.load_asset(path) if unreal.EditorAssetLibrary.does_asset_exist(path) else unreal.AssetToolsHelpers.get_asset_tools().create_asset(
        name, folder, unreal.MaterialInstanceConstant, unreal.MaterialInstanceConstantFactoryNew())
    if not one:
        raise RuntimeError(f"{name} could not be made")
    EDIT.set_material_instance_parent(one, of)
    for word, picture in pictures.items():
        EDIT.set_material_instance_texture_parameter_value(one, word, picture)
    EDIT.update_material_instance(one)
    unreal.EditorAssetLibrary.save_loaded_asset(one)


class Maker:
    """One material around one piece of HLSL."""

    def __init__(self, name, **properties):
        path = f"{HOME}/M_{name}"
        if unreal.EditorAssetLibrary.does_asset_exist(path):
            self.made = unreal.load_asset(path)
            EDIT.delete_all_material_expressions(self.made)
        else:
            self.made = unreal.AssetToolsHelpers.get_asset_tools().create_asset(f"M_{name}", HOME, unreal.Material, unreal.MaterialFactoryNew())
        if not self.made:
            raise RuntimeError(f"M_{name} could not be made")
        # Without these two Unreal draws a stand-in, or makes the material again at every start.
        for key, value in {"used_with_nanite": True, "used_with_instanced_static_meshes": True, **properties}.items():
            self.made.set_editor_property(key, value)
        self.inputs, self.y = {}, -400

    def node(self, kind, **values):
        self.y += 100
        made = EDIT.create_material_expression(self.made, kind, -1000, self.y)
        for name, value in values.items():
            made.set_editor_property(name, value)
        return made

    def join(self, one, out, other, into):
        if not EDIT.connect_material_expressions(one, out, other, into):
            raise RuntimeError(f"{self.made.get_name()}: {one.get_name()}.{out} does not fit {other.get_name()}.{into}")

    def corner(self):
        tint = self.node(unreal.MaterialExpressionVertexColor)
        self.inputs.update(UV=(self.node(unreal.MaterialExpressionTextureCoordinate), ""), Tint=(tint, ""), Kinds=(tint, "A"))
        return self

    def picture(self, name, found, sampler, tiling=1.0, index=0, up=-1.0):
        at = self.node(unreal.MaterialExpressionTextureCoordinate, coordinate_index=index, u_tiling=tiling, v_tiling=tiling * up)
        one = self.node(unreal.MaterialExpressionTextureSample, texture=found, sampler_type=sampler)
        self.join(at, "", one, "UVs")
        self.inputs[name] = (one, "RGB")
        return self

    def own(self, name, found, sampler, index=0):
        """A picture that each instance of this material can change."""
        at = self.node(unreal.MaterialExpressionTextureCoordinate, coordinate_index=index)
        one = self.node(unreal.MaterialExpressionTextureSampleParameter2D, parameter_name=name, texture=found, sampler_type=sampler)
        self.join(at, "", one, "UVs")
        self.inputs[name] = (one, "RGB")
        return self

    def copies(self, *names):
        """Numbers that each copy brings along."""
        for index, name in enumerate(names):
            self.value(name, unreal.MaterialExpressionPerInstanceCustomData, data_index=index, const_default_value=0.8)
        return self

    def worn_by(self, first, usual, *names):
        """The same, for what stands as copies in one place and as part of a house in another: that one takes the usual number."""
        for index, name in enumerate(names):
            self.value(name, unreal.MaterialExpressionPerInstanceCustomData, data_index=first + index, const_default_value=usual)
        return self

    def scan(self, textures, name, metres):
        return self.picture("Scan", textures[f"T_{name}_colour"], COLOUR, 1.0 / metres).picture("Form", textures[f"T_{name}_form"], LINEAR, 1.0 / metres)

    def piece(self, textures, *names):
        """Pictures that lie over a whole piece of land, each piece with its own. Worn: lighter, darker or browner than usual, from
        the aerial photograph, where one half stands for as usual."""
        for name in names:
            self.own(name, textures["T_soil_form"], LINEAR, 1)
        return self

    def value(self, name, kind, out="", **values):
        self.inputs[name] = (self.node(kind, **values), out)
        return self

    def look(self):
        turned = self.node(unreal.MaterialExpressionTransform, transform_source_type=unreal.MaterialVectorCoordTransformSource.TRANSFORMSOURCE_WORLD, transform_type=unreal.MaterialVectorCoordTransform.TRANSFORM_TANGENT)
        self.join(self.node(unreal.MaterialExpressionCameraVectorWS), "", turned, "")
        self.inputs["Look"] = (turned, "")
        return self

    def inside(self):
        """Where in the model, in centimetres, and from where one looks, both as the model lies."""
        turned = self.node(unreal.MaterialExpressionTransform, transform_source_type=unreal.MaterialVectorCoordTransformSource.TRANSFORMSOURCE_WORLD, transform_type=unreal.MaterialVectorCoordTransform.TRANSFORM_INSTANCE)
        self.join(self.node(unreal.MaterialExpressionCameraVectorWS), "", turned, "")
        self.inputs["Look"] = (turned, "")
        self.inputs["Stand"] = (self.node(unreal.MaterialExpressionLocalPosition), "")
        return self

    def moved(self, code, *names):
        """Shifts the corners. Names: numbers of the copy that the code wants."""
        inputs = [unreal.CustomInput() for _ in range(4 + len(names))]
        tint = self.node(unreal.MaterialExpressionVertexColor)
        given = {"Tint": (tint, ""), "Kinds": (tint, "A"), "Seconds": (self.node(unreal.MaterialExpressionTime), ""), "Stand": (self.node(unreal.MaterialExpressionLocalPosition), "")}
        for name, index in names:
            given[name] = (self.node(unreal.MaterialExpressionPerInstanceCustomData, data_index=index, const_default_value=0.0), "")
        for one, name in zip(inputs, given):
            one.set_editor_property("input_name", name)
        drawn = EDIT.create_material_expression(self.made, unreal.MaterialExpressionCustom, -300, 900)
        for key, value in (("code", code), ("output_type", FLOAT3), ("inputs", inputs)):
            drawn.set_editor_property(key, value)
        for name, (one, out) in given.items():
            self.join(one, out, drawn, name)
        if not EDIT.connect_material_property(drawn, "", unreal.MaterialProperty.MP_WORLD_POSITION_OFFSET):
            raise RuntimeError(f"{self.made.get_name()}: the wind could not be connected")
        return self

    def finish(self, code, specular=0.5, metal=0.0, more=(), **into):
        outputs = []
        for name, kind in (("Normal", FLOAT3), ("Roughness", FLOAT), ("Occlusion", FLOAT), *more):
            one = unreal.CustomOutput()
            one.set_editor_property("output_name", name)
            one.set_editor_property("output_type", kind)
            outputs.append(one)
        names = []
        for name in self.inputs:
            one = unreal.CustomInput()
            one.set_editor_property("input_name", name)
            names.append(one)
        if "Worn" in self.inputs:
            code = "float3 Wear = Worn * 2.0f;\n" + code
        drawn = EDIT.create_material_expression(self.made, unreal.MaterialExpressionCustom, -300, 0)
        for key, value in (("code", HASH + code), ("output_type", FLOAT3), ("inputs", names), ("additional_outputs", outputs)):
            drawn.set_editor_property(key, value)
        for name, (one, out) in self.inputs.items():
            self.join(one, out, drawn, name)
        to = unreal.MaterialProperty
        for out, where in (("return", to.MP_BASE_COLOR), ("Normal", to.MP_NORMAL), ("Roughness", to.MP_ROUGHNESS), ("Occlusion", to.MP_AMBIENT_OCCLUSION), *((out, getattr(to, where)) for where, out in into.items())):
            # The first output of a custom node has no name of its own in some versions.
            if not EDIT.connect_material_property(drawn, out, where) and not (out == "return" and EDIT.connect_material_property(drawn, "", where)):
                raise RuntimeError(f"{self.made.get_name()}: {out} could not be connected")
        for value, where in ((metal, to.MP_METALLIC), (specular, to.MP_SPECULAR)):
            if value is None:
                continue
            EDIT.connect_material_property(self.node(unreal.MaterialExpressionConstant, r=value), "", where)
        zoomies_runner.compile_material(self.made)
        unreal.EditorAssetLibrary.save_loaded_asset(self.made)


def materials(task):
    t = {}
    for name in ("brick", "stucco", "concrete", "broomed", "asphalt", "soil"):
        for kind in ("colour", "form"):
            t[f"T_{name}_{kind}"] = texture(SCANS, f"T_{name}_{kind}", "jpg", kind == "colour")
    task.enter_progress_frame(1, "Walls and roofs")
    Maker("brick").corner().scan(t, "brick", 1.4).finish(BRICK)
    Maker("siding").corner().finish(SIDING)
    Maker("shingle").corner().finish(SHINGLE, 0.3)
    for first, name in enumerate(("trim", "paint")):
        Maker(name).corner().scan(t, "stucco", 1.8).worn_by(first * 3, 1.0, "Red", "Green1", "Blue").finish("Tint *= float3(Red, Green1, Blue);" + SMOOTH)
    Maker("metal").corner().scan(t, "stucco", 1.8).finish(SMOOTH, 0.5, 0.6)
    Maker("foundation").corner().scan(t, "concrete", 2.4).finish(STONY)
    Maker("roofflat").corner().scan(t, "concrete", 2.4).finish(STONY)
    Maker("frost").corner().scan(t, "stucco", 1.8).finish(SMOOTH)
    Maker("glass").corner().look().worn_by(6, -1.0, "Seed", "Down").finish(GLASS, 0.7)
    Maker("wood").corner().finish(WOOD, 0.3)
    Maker("bark").corner().finish(BARK, 0.25)
    leaves = Maker("leaves", used_with_instanced_static_meshes=True, two_sided=True, shading_model=unreal.MaterialShadingModel.MSM_TWO_SIDED_FOLIAGE).corner()
    for index, name in enumerate(("Tone", "Red")):
        leaves.value(name, unreal.MaterialExpressionPerInstanceCustomData, data_index=index, const_default_value=1.0 - index)
    leaves.moved(RUSTLE, ("Red", 1)).finish(LEAVES, 0.4, 0.0, (("Glow", FLOAT3),), MP_SUBSURFACE_COLOR="Glow")
    task.enter_progress_frame(1, "The ground")
    Maker("concrete").corner().scan(t, "broomed", 2.0).piece(t, "Worn").finish(CONCRETE)
    # Steps and slabs that belong to a house: the same concrete, without a place on the photograph.
    Maker("slab").corner().scan(t, "broomed", 2.0).value("Worn", unreal.MaterialExpressionConstant3Vector, constant=unreal.LinearColor(0.5, 0.5, 0.5, 1.0)).finish(CONCRETE)
    Maker("asphalt").corner().scan(t, "asphalt", 2.0).piece(t, "Worn").finish(ASPHALT)
    Maker("soil").corner().scan(t, "soil", 1.0).piece(t, "Worn", "Kind").finish(SOIL, 0.25)
    for name, deep, size in (("water", (0.012, 0.020, 0.014), 1.0), ("pool", (0.10, 0.36, 0.42), 0.5)):
        Maker(name).corner().value("Seconds", unreal.MaterialExpressionTime).value("Deep", unreal.MaterialExpressionConstant3Vector, constant=unreal.LinearColor(*deep, 1.0)).value("Size", unreal.MaterialExpressionConstant, r=size).finish(WATER, 0.3)
    grass = Maker("grass", used_with_instanced_static_meshes=True, two_sided=True, shading_model=unreal.MaterialShadingModel.MSM_TWO_SIDED_FOLIAGE, tangent_space_normal=True).corner()
    for index, name in enumerate(("Red", "Green1", "Blue")):
        grass.value(name, unreal.MaterialExpressionPerInstanceCustomData, data_index=index, const_default_value=1.0)
    grass.moved(SWAY, ("Gone", 3)).finish(GRASS, 0.12, 0.0, (("Glow", FLOAT3),), MP_SUBSURFACE_COLOR="Glow")
    task.enter_progress_frame(1, "Cars")
    coat = {"used_with_instanced_static_meshes": True, "shading_model": unreal.MaterialShadingModel.MSM_CLEAR_COAT}
    lacquer = (("Coat", FLOAT), ("CoatRough", FLOAT))
    under = {"MP_CUSTOM_DATA0": "Coat", "MP_CUSTOM_DATA1": "CoatRough"}
    Maker("carpaint", **coat).corner().copies("Red", "Green1", "Blue").finish(CARPAINT, 0.5, 0.0, lacquer, **under)
    Maker("carglass", used_with_instanced_static_meshes=True).corner().inside().finish(CARGLASS, 1.0)
    for number, names in enumerate(CARS):
        skins = {name: {word: texture(SCANS, f"T_car_{name}_{kind}", "jpg", kind == "colour") for word, kind in (("Skin", "colour"), ("Shape", "shape"), ("Sheen", "metal"))} for name in names}
        kind = ("car1", "car4")[number]
        made = Maker(kind, two_sided=True, **(coat if number else {"used_with_instanced_static_meshes": True})).corner()
        for word, sampler in (("Skin", COLOUR), ("Shape", LINEAR), ("Sheen", LINEAR)):
            made.own(word, skins[names[0]][word], sampler)
        if number:
            made.copies("Red", "Green1", "Blue").finish(CARPANEL, 0.5, None, (("Metal", FLOAT), *lacquer), MP_METALLIC="Metal", **under)
        else:
            made.finish(CARSKIN, 0.5, None, (("Metal", FLOAT),), MP_METALLIC="Metal")
        for name, own in skins.items():
            instance(HOME, f"MI_{kind}_{name}", made.made, own)


def ground(piece):
    """The ground's materials, with the pictures of this piece."""
    folder = f"{MODELS}/{piece}"
    worn = texture(PLACE / piece, "T_ground_tint", "jpg", False, folder)
    (MADE / piece).mkdir(parents=True, exist_ok=True)
    plain = MADE / piece / "T_ground_kind.tga"
    if not unreal.ZoomiesShowcaseMaker.unpack_picture(str(PLACE / piece / "T_ground_kind.zpic"), str(plain)):
        raise RuntimeError(f"{piece}/T_ground_kind.zpic can't be read")
    kind = texture(MADE / piece, "T_ground_kind", "tga", False, folder)
    plain.unlink()
    for name, pictures in (("concrete", {"Worn": worn}), ("asphalt", {"Worn": worn}), ("soil", {"Worn": worn, "Kind": kind})):
        instance(folder, f"MI_{name}", unreal.load_asset(f"{HOME}/M_{name}"), pictures)


def whole(folder):
    note = MADE / folder / "whole.txt"
    return note.exists() and note.read_text() == state(folder)


def tidy():
    """Takes away what was made for pieces that are not in this package any more, and the notes of those that are made again."""
    for one in MADE.iterdir() if MADE.is_dir() else ():
        if one.is_file():
            one.unlink()
        elif one.name not in ("Shared", *PIECES):
            shutil.rmtree(one)
        elif not whole(one.name):
            (one / "whole.txt").unlink(missing_ok=True)


def settle(folder):
    """Unreal still works on the models in the background, mostly on what their shade needs. Waits for it and notes how far everything is done."""
    unreal.ZoomiesMaking.finish_all()
    unreal.ZoomiesShowcaseMaker.forget()
    (MADE / folder / "settled.txt").write_text("All models older than this file are finished.")


def forget_unfinished(folder):
    """A run that was cut short leaves models that look finished but aren't: the game would finish them while he flies, for minutes."""
    note = MADE / folder / "settled.txt"
    settled = note.stat().st_mtime if note.exists() else 0
    for one in (MADE / folder).glob("*.sum"):
        if one.stat().st_mtime > settled:
            one.unlink()


def models(folder, where, *names):
    """A few at a time. Those that are made already stay."""
    at_once = 72  # enough to keep ten cores busy; the maker itself makes fewer side by side where they are large
    if not whole(folder):
        forget_unfinished(folder)
    for name in names:
        file = str(PLACE / folder / f"{name}.zsm")
        count = unreal.ZoomiesShowcaseMaker.count_models(file)
        if not count:
            raise RuntimeError(f"{folder}/{name}.zsm can't be read")
        for first in range(0, count, at_once):
            # The window on the Mac shows the last line that begins like this.
            unreal.log(f"Earth Zoomies: {where}{WORDS[name]} {first + 1} of {count}")
            trouble = unreal.ZoomiesShowcaseMaker.make_models(file, f"{MODELS}/{folder}", HOME, first, at_once)
            if trouble:
                raise RuntimeError(trouble)
            if (first // at_once) % 2:
                settle(folder)
    # With the next piece on top, the work in the background would take more memory than a Mac has.
    settle(folder)
    (MADE / folder / "whole.txt").write_text(state(folder))


def took(what, since):
    """One line for the flight report. Returns the time now."""
    now = time.monotonic()
    with open(unreal.Paths.convert_relative_path_to_full(unreal.Paths.project_log_dir()) + "times.txt", "a") as file:
        file.write(f"test area, {what}: {now - since:.0f} s\n")
    return now


def run():
    """Returns how many pieces are left for the next time."""
    tidy()
    if not PIECES:
        unreal.log("Earth Zoomies: no finely built land in this package")
        return 0
    clock = time.monotonic()
    until = clock + 60 * float(os.environ.get("ZOOMIES_MINUTES") or "inf")
    with unreal.ScopedSlowTask(5 + len(PIECES), "Building the finely built land") as task:
        materials(task)
        clock = took("materials", clock)
        task.enter_progress_frame(1, "Trees and cars")
        models("Shared", "", *(name for name in ("Small", "Kit", "Trees") if (PLACE / "Shared" / f"{name}.zsm").exists()))
        clock = took("trees and cars", clock)
        for index, piece in enumerate(PIECES):
            task.enter_progress_frame(1, piece)
            if whole(piece):
                continue
            if index and time.monotonic() > until:
                left = sum(not whole(piece) for piece in PIECES)
                unreal.log(f"Earth Zoomies: land left to make: {left}")
                return left
            ground(piece)
            models(piece, f"square kilometer {index + 1} of {len(PIECES)}, ", "Ground", "Homes")
            clock = took(f"square kilometer {index + 1}", clock)
    return 0
