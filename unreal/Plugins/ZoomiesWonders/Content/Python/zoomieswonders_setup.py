"""Makes the assets of the seven wonders: pictures, materials, shapes, and for each wonder a book that says what stands where.

Run by zoomies_runner (see ZoomiesCore), also without a window or a graphics chip. The files are too large for Git: they come
in packs that unzip into Plugins/ZoomiesWonders/Art. Wonders without files there are left out, and those already made are skipped.
"""
import hashlib
import importlib
import json
import os
import sys
import time
from pathlib import Path

import unreal
import zoomies_runner

HERE = Path(__file__).resolve().parent
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))
import wonder_places  # noqa: E402

BUILD = 11                                                                       # raise it, and every wonder is made again
ROOT = "/ZoomiesWonders"
ART = HERE.parents[1] / "Art"
WONDERS = ("giza", "pharos", "olympia", "mausoleum", "babylon", "rhodes", "artemis")
FIRST = "babylon"                                                               # the quest leads there
NIGHT = {"mausoleum"}
# Water that the game draws by formula: name in the files, and its colour.
WATER = {"Sea": (.0048, .060, .110), "The Nile": (.020, .045, .040), "Marsh water": (.010, .028, .022)}

# Land from where a wonder's own ends to the horizon: how high (metres, under the lowest of its edge), and the edge's colour. The others have the sea.
# Pharos has the sea too, and land only in the south: from this many metres south of its middle on.
BEYOND = {"babylon": (-4, (.22, .10, .018)), "giza": (-12, (.36, .18, .055)), "olympia": (-9, (.055, .055, .018)), "artemis": (-5, (.070, .076, .022)), "pharos": (13, (.040, .021, .006))}
BEYOND_FROM = {"pharos": 1990}

# Leaves whose picture, shade and tint are each dark already: together they came out black.
PAINT = {"M_Pharos_Scrub": (5.2, 5.0, 6.0), "M_Pharos_TreeCrowns": (2, 2, 2), "M_Pharos_TreeCrowns2": (3, 3, 3), "M_Olympia_TreeLeaves": (2.6, 2.6, 2.4), "M_Rhodes_TreeLeaves": (2.6, 2.6, 2.4), "M_Mausoleum_TreeLeaves": (2.6, 2.6, 2.4), "M_Artemis_TreeLeaves": (2.6, 2.6, 2.4)}

# Figures carved of marble. In the files they are of limestone, which comes out green and as dull as old bronze beside the white columns.
MARBLE = {"M_Artemis_Figures", "M_Mausoleum_Statues", "M_Olympia_MarbleFigure"}

# What glows although its file does not say so: the flames of the oil lamps.
GLOW = {"M_Babylon_Ember": (2.6, 1.0, .20)}

# Glazed tiles: as smooth as in the files they turned into plain white patches in the sun.
ROUGH = {"M_Babylon_Frieze": .8, "M_Babylon_HallFrieze": .8}

# What shimmers in each wonder's gate.
SHINE = {
    "babylon": ((.28, .92, .86), (1, .78, .32)), "rhodes": ((.22, .78, 1), (1, .82, .34)), "giza": ((1, .80, .28), (.24, .84, .92)), "pharos": ((1, .56, .24), (.50, .44, 1)),
    "olympia": ((1, .80, .38), (.55, .75, 1)), "mausoleum": ((.62, .76, 1), (1, .70, .36)), "artemis": ((1, .72, .82), (.68, .90, .60)),
}


def ready():
    return [w for w in WONDERS if (ART / w / f"{w}.json").is_file()]


def print_of(wonder):
    """Changes with the wonder's files and with this script. A half unpacked file has another size, so it counts too."""
    files = sorted(f for f in (ART / wonder).rglob("*") if f.is_file() and not f.name.startswith("."))
    return f"{BUILD} " + hashlib.sha1("\n".join(f"{f.relative_to(ART)} {f.stat().st_size}" for f in files).encode()).hexdigest()[:12]


# zoomies_runner runs this script again whenever VERSION is another than last time, so also after a new pack.
VERSION = " ".join([str(BUILD), *(f"{w}:{print_of(w).split()[1]}" for w in ready())])

edit = unreal.MaterialEditingLibrary
library = unreal.EditorAssetLibrary
tools = unreal.AssetToolsHelpers.get_asset_tools()
Sampler = unreal.MaterialSamplerType
Property = unreal.MaterialProperty
Usage = unreal.MaterialUsage
Out = unreal.CustomMaterialOutputType


def tell(thing, **values):
    """Sets what this version of Unreal knows, and says what it doesn't."""
    for name, value in values.items():
        try:
            thing.set_editor_property(name, value)
        except Exception as problem:
            unreal.log_warning(f"Earth Zoomies: {thing.get_class().get_name()}.{name} was not set: {problem}")


def bring(source, folder, name, options=None):
    task = unreal.AssetImportTask()
    for key, value in dict(filename=str(source), destination_path=folder, destination_name=name, automated=True, replace_existing=True, save=False).items():
        task.set_editor_property(key, value)
    if options:
        task.set_editor_property("options", options)
    tools.import_asset_tasks([task])


# --- Pictures -------------------------------------------------------------------

def picture(source, folder, kind):
    name = source.stem if source.stem.startswith("T_") else f"T_{source.stem}"
    path = f"{folder}/{name}"
    if not library.does_asset_exist(path):
        bring(source, folder, name)
        made = unreal.load_asset(path)
        if not made:
            raise RuntimeError(f"{source.name} did not import")
        compression = unreal.TextureCompressionSettings
        made.set_editor_property("srgb", kind in ("color", "glow"))
        made.set_editor_property("compression_settings", {"normal": compression.TC_NORMALMAP, "rough": compression.TC_MASKS}.get(kind, compression.TC_DEFAULT))
        if kind == "normal":
            made.set_editor_property("flip_green_channel", True)      # the files have green pointing up
        library.save_loaded_asset(made)
    return unreal.load_asset(path)


# --- Materials --------------------------------------------------------------------
# Every number has an f: a double stops the Mac's shader compiler.

NOISE = """
struct Cloth
{
    float Hash(float2 P) { float3 Q = frac(float3(P.x, P.y, P.x) * 0.1031f); Q += dot(Q, Q.yzx + 33.33f); return frac((Q.x + Q.y) * Q.z); }
    float Noise(float2 P)
    {
        float2 I = floor(P), F = frac(P); F = F * F * (3.0f - 2.0f * F);
        return lerp(lerp(Hash(I), Hash(I + float2(1.0f, 0.0f)), F.x), lerp(Hash(I + float2(0.0f, 1.0f)), Hash(I + float2(1.0f, 1.0f)), F.x), F.y);
    }
    float Cloud(float2 P) { return Noise(P) * 0.5f + Noise(P * 2.03f + 7.1f) * 0.27f + Noise(P * 4.1f + 3.7f) * 0.15f + Noise(P * 8.3f) * 0.08f; }
} N;
"""
# Corner: the colour painted on the shape. ZoomiesWonderMaker keeps the file's numbers, so CornerGamma is 1.
# Second: openness to the light, and the share of verdigris on bronze.
SURFACE = NOISE + """
float3 Painted = lerp(float3(1.0f, 1.0f, 1.0f), pow(max(Corner, 0.0001f), CornerGamma), HasCorner);
float3 Colour = Map.rgb * Paint.rgb * Painted * Tone;
float2 At = UV * Tile;
float Wide = N.Cloud(At * 0.055f), Fine = N.Cloud(At * 0.9f + 13.0f);
Colour *= 1.0f + Macro * (Wide - 0.5f) * 1.4f + Macro * (Fine - 0.5f) * 0.4f;
float Flat = smoothstep(0.55f, 0.95f, Facing.z);
Colour = lerp(Colour, DustColour.rgb * (0.7f + 0.6f * Fine), saturate(Dust * Flat * (0.5f + Wide)));
float Damp = Moss * smoothstep(0.52f, 0.72f, N.Cloud(At * 0.21f + 40.0f)) * (0.4f + 0.6f * Flat);
Colour = lerp(Colour, float3(0.085f, 0.105f, 0.030f) * (0.6f + 0.8f * Fine), saturate(Damp));
float Green = saturate(Second.y) * Bronze;
Rough = saturate(lerp(RoughMap * RoughBase, 0.86f, Green));
Metal = MetalBase * (1.0f - 0.92f * Green);
Open = lerp(1.0f, saturate(Second.x), Shade);
Normal = normalize(float3(Slope.xy * Steep, max(Slope.z, 0.05f)));
return saturate(Colour);
"""
# Leaves as the scans and the game have them are all of one bright green and lie flat. Here they are deeper, no two bushes are the same,
# and each leaf is turned its own way. Hang is 1 for what hangs down a wall: its strands cast shade between them.
LEAVES = NOISE + """
float3 P = Where * 0.01f;
float Patch = N.Cloud(P.xy * 0.23f + P.z * 0.31f), Twig = N.Cloud(P.xz * 1.7f + P.y * 1.3f);
float Green = saturate((Colour.g - max(Colour.r * 0.9f, Colour.b)) * 9.0f);
float3 Deep = Colour * lerp(float3(0.50f, 0.66f, 0.50f), float3(0.78f, 0.84f, 0.52f), Patch);
float2 Leaf = UV * lerp(float2(26.0f, 26.0f), float2(34.0f, 68.0f), Hang);
float Near = 1.0f - smoothstep(600.0f, 2500.0f, Depth);    // farther off a leaf is smaller than a pixel
Normal = normalize(float3((N.Noise(Leaf) - 0.5f) * 1.1f * Near, (N.Noise(Leaf + 51.7f) - 0.5f) * 1.1f * Near, 1.0f));
float Strand = smoothstep(0.25f, 0.75f, N.Noise(float2(UV.x * 9.0f + (P.x + P.y) * 1.3f, UV.y * 2.2f)));
float3 Made = lerp(Colour * 0.86f, Deep, Green) * (0.62f + 0.72f * Twig);
return Made * lerp(1.0f, 0.24f + 0.52f * Strand, Hang);
"""
# In the small copies of a picture fine leaves fade to nothing, and trees would stand bare from afar.
FULL = """
return A * (1.0f + 1.7f * (1.0f - 0.85f * Hang) * smoothstep(2500.0f, 16000.0f, distance(Where, Eye)));
"""
WAVES = NOISE + """
float2 At = UV * Size.xy;
float2 Lean = float2(0.0f, 0.0f);
float Long = 38.0f, High = 1.0f, Lost = 0.0f;
for (int I = 0; I < 7; I++)
{
    float Turn = 0.7f + float(I) * 1.13f;
    float2 Way = float2(cos(Turn), sin(Turn));
    float2 P = At / Long + Way * Time * (0.16f + 0.05f * float(I));
    float E = 0.08f, Here = N.Noise(P);
    // Waves smaller than a pixel would only shimmer.
    float Clear = 1.0f - smoothstep(0.3f, 1.0f, length(fwidth(At)) / Long * 2.0f);
    Lean += float2(N.Noise(P + float2(E, 0.0f)) - Here, N.Noise(P + float2(0.0f, E)) - Here) / E * High * Clear;
    Lost += High * High * (1.0f - Clear);
    Long *= 0.52f; High *= 0.72f;
}
Normal = normalize(float3(-Lean * Chop, 1.0f));
// What is too small to see still breaks up what the sea mirrors. Without this, clouds lie on it like oil.
Rough = saturate(0.07f + 2.2f * Chop * sqrt(Lost));
return Deep.rgb * (0.85f + 0.3f * N.Cloud(At * 0.01f));
"""
# A lighthouse's beam: softest at its edges and gone at its end. V is 1 at the lamp.
BEAM = """
float Edge = abs(dot(normalize(Facing), normalize(Eye)));
return float3(1.0f, 0.60f, 0.27f) * 0.60f * pow(saturate(UV.y), 1.7f) * pow(saturate(Edge), 2.0f);
"""
FLAME = NOISE + """
float2 P = float2(UV.x * 2.0f - 1.0f, 1.0f - UV.y);
P.x += (N.Noise(float2(P.y * 2.4f - Time * 1.7f, 3.0f)) - 0.5f) * 0.55f * P.y;
float Wide = 0.62f * sqrt(saturate(P.y * 7.0f)) * pow(saturate(1.0f - P.y), 0.75f);
float Lick = N.Cloud(float2(P.x * 2.6f, P.y * 2.2f - Time * 2.3f));
float Body = saturate((Wide - abs(P.x)) / 0.22f + (Lick - 0.62f) * 2.4f * saturate(P.y * 2.0f));
Body *= saturate((1.0f - P.y) * 5.0f) * saturate((1.0f - abs(P.x)) * 6.0f);
return lerp(float3(1.0f, 0.16f, 0.015f), float3(1.0f, 0.62f, 0.20f), Body * Body) * Body * Body * Glow;
"""

# The window of a gate. Eye runs from the sheet to the camera; Across, Down and Facing are how the sheet stands.
# First where to look in the picture, which slides a little against the ring as one moves past, then what one sees.
WINDOW_LOOK = """
float2 P = (UV * 2.0f - 1.0f) * 1.18f;
float R = length(P);
float3 Way = float3(dot(Eye, Across.rgb), dot(Eye, Down.rgb), dot(Eye, Facing.rgb));
float Side = Way.z < 0.0f ? -1.0f : 1.0f;
float2 Slide = clamp(Way.xy / max(abs(Way.z), 0.05f), -1.0f, 1.0f) * -0.10f;
float2 Look = (P + Slide) * float2(Side, 1.35f / Aspect) * 0.92f;
Look += 0.006f * float2(sin(P.y * 14.0f + Time * 1.7f), cos(P.x * 12.0f + Time * 1.4f)) * smoothstep(0.35f, 0.95f, R);
return clamp(Look * 0.5f + 0.5f, 0.004f, 0.996f);
"""
WINDOW = """
float2 P = (UV * 2.0f - 1.0f) * 1.18f;
float R = length(P);
float Angle = atan2(P.y, P.x);
float W = R + 0.015f * sin(Angle * 7.0f + Time * 2.0f) + 0.009f * sin(Angle * 13.0f - Time * 2.6f);
float Inner = 1.0f - smoothstep(0.86f, 0.96f, W);
float3 Energy = lerp(Warm.rgb, Cool.rgb, 0.5f + 0.5f * sin(Angle * 4.0f + Time * 1.1f));
float A = (W - 0.94f) / 0.025f, B = (W - 0.99f) / 0.098f;
float Rim = exp(-A * A), Halo = exp(-B * B);
// Until the wonder behind it stands, light turns in the ring. The picture opens from the middle.
float Swirl = 0.5f + 0.5f * sin(Angle * 3.0f + R * 9.0f - Time * 2.4f);
float3 Closed = Energy * (0.10f + 0.55f * Swirl * Swirl * R);
float Seen = Shown * smoothstep(0.0f, 0.25f, Open * 1.25f - R);
Alpha = saturate(Inner * lerp(0.72f, 0.98f, Seen) + Rim + Halo * 0.5f);
return lerp(Closed, Picture, Seen) * Inner + Energy * (Rim * 3.0f + Halo * 0.9f);
"""
SHAFT = """
float X = abs(UV.x * 2.0f - 1.0f), Y = 1.0f - UV.y;
float Soft = pow(saturate(1.0f - X), 1.6f);
float Ribbons = 0.6f + 0.4f * sin(UV.x * 17.0f + Y * 10.0f - Time * 2.4f);
float Rise = 0.65f + 0.35f * sin(Y * 18.0f - Time * 3.1f);
float Ends = smoothstep(0.0f, 0.08f, Y) * (1.0f - smoothstep(0.70f, 1.0f, Y));
return lerp(Warm.rgb, Cool.rgb, 0.45f + 0.45f * sin(Y * 6.28f - Time * 1.4f)) * Soft * Ribbons * Rise * Ends * Glow;
"""


class Graph:
    """A short way to write a material."""

    def __init__(self, name, **settings):
        path = f"{ROOT}/Materials/{name}"
        if library.does_asset_exist(path):
            library.delete_asset(path)
        self.material = tools.create_asset(name, f"{ROOT}/Materials", unreal.Material, unreal.MaterialFactoryNew())
        if not self.material:
            raise RuntimeError(f"{name} could not be made")
        for key, value in settings.items():
            self.material.set_editor_property(key, value)
        for usage in (Usage.MATUSAGE_INSTANCED_STATIC_MESHES, Usage.MATUSAGE_NANITE):
            edit.set_base_material_usage(self.material, usage)
        self.row = 0

    def node(self, kind, **settings):
        self.row += 1
        made = edit.create_material_expression(self.material, kind, -900 - 260 * (self.row % 3), 130 * self.row - 900)
        for key, value in settings.items():
            made.set_editor_property(key, value)
        return made

    def number(self, name, value):
        return self.node(unreal.MaterialExpressionScalarParameter, parameter_name=name, default_value=value)

    def color(self, name, *rgb):
        return self.node(unreal.MaterialExpressionVectorParameter, parameter_name=name, default_value=unreal.LinearColor(*rgb, 1))

    def map(self, name, texture, kind):
        return self.node(unreal.MaterialExpressionTextureSampleParameter2D, parameter_name=name, texture=texture, sampler_type=kind)

    def custom(self, code, inputs, kind=Out.CMOT_FLOAT3, **more):
        pins, outs = [], []
        for name in inputs:
            pin = unreal.CustomInput()
            pin.set_editor_property("input_name", name)
            pins.append(pin)
        for name, what in more.items():
            out = unreal.CustomOutput()
            out.set_editor_property("output_name", name)
            out.set_editor_property("output_type", what)
            outs.append(out)
        made = self.node(unreal.MaterialExpressionCustom, code=code, output_type=kind, inputs=pins, additional_outputs=outs)
        for name, source in inputs.items():
            one, output = source if isinstance(source, tuple) else (source, "")
            if not edit.connect_material_expressions(one, output, made, name):
                raise RuntimeError(f"{self.material.get_name()}: {name} could not be connected")
        return made

    def out(self, source, into, output=""):
        # The first output of a custom node is called "return" in some versions.
        if not edit.connect_material_property(source, output, into) and not (output == "" and edit.connect_material_property(source, "return", into)):
            raise RuntimeError(f"{self.material.get_name()}: {into} could not be connected")

    def shine(self, source, output=""):
        """Light as bright on screen as its number says, 1 about white, whether the sun outside has 100,000 lux or ten."""
        made = self.node(unreal.MaterialExpressionEyeAdaptationInverse)
        if not edit.connect_material_expressions(source, output, made, ""):
            raise RuntimeError(f"{self.material.get_name()}: the light could not be connected")
        self.out(made, Property.MP_EMISSIVE_COLOR)

    def done(self):
        zoomies_runner.compile_material(self.material)
        library.save_loaded_asset(self.material)
        return self.material


def surface(name, plain, leaf=False, **settings):
    g = Graph(name, **settings)
    uv = g.node(unreal.MaterialExpressionTextureCoordinate)
    second = g.node(unreal.MaterialExpressionTextureCoordinate, coordinate_index=1)
    color = g.map("ColorMap", plain["color"], Sampler.SAMPLERTYPE_COLOR)
    slope = g.map("NormalMap", plain["normal"], Sampler.SAMPLERTYPE_NORMAL)
    rough = g.map("RoughMap", plain["rough"], Sampler.SAMPLERTYPE_MASKS)
    glow = g.map("GlowMap", plain["color"], Sampler.SAMPLERTYPE_COLOR)
    inputs = {
        "UV": uv, "Second": second, "Map": (color, "RGB"), "Slope": (slope, "RGB"), "RoughMap": (rough, "G"),
        "Corner": g.node(unreal.MaterialExpressionVertexColor), "Facing": g.node(unreal.MaterialExpressionVertexNormalWS),
        "Tone": g.node(unreal.MaterialExpressionPerInstanceCustomData3Vector, data_index=0, const_default_value=unreal.LinearColor(1, 1, 1, 1)),
        "Paint": g.color("Paint", 1, 1, 1), "DustColour": g.color("DustColour", .6, .45, .25),
    }
    for key, value in dict(HasCorner=0, CornerGamma=1, Tile=2, Macro=0, Dust=0, Moss=0, RoughBase=1, MetalBase=0, Steep=1, Bronze=0, Shade=0).items():
        inputs[key] = g.number(key, float(value))
    drawn = g.custom(SURFACE, inputs, Rough=Out.CMOT_FLOAT1, Metal=Out.CMOT_FLOAT1, Open=Out.CMOT_FLOAT1, Normal=Out.CMOT_FLOAT3)
    if leaf:
        where = g.node(unreal.MaterialExpressionTruncateLWC)
        edit.connect_material_expressions(g.node(unreal.MaterialExpressionWorldPosition), "", where, "")
        hang = g.number("Hang", 0.0)
        painted = g.custom(LEAVES, {"Colour": drawn, "Where": where, "UV": uv, "Hang": hang, "Depth": g.node(unreal.MaterialExpressionPixelDepth)}, Normal=Out.CMOT_FLOAT3)
    else:
        painted = drawn
    g.out(painted, Property.MP_BASE_COLOR)
    for output, into in (("Rough", Property.MP_ROUGHNESS), ("Metal", Property.MP_METALLIC), ("Open", Property.MP_AMBIENT_OCCLUSION), ("Normal", Property.MP_NORMAL)):
        g.out(painted if leaf and output == "Normal" else drawn, into, output)
    if leaf:                                                                  # leaves that shine like stone look like crumpled foil
        g.out(g.number("Specular", .18), Property.MP_SPECULAR)
    if leaf:                                                                  # sun on the far side shines through
        g.out(g.custom("return Colour * Tint.rgb;", {"Colour": painted, "Tint": g.color("Through", .42, .55, .16)}), Property.MP_SUBSURFACE_COLOR)
    else:
        g.shine(g.custom("return Map * Glow.rgb;", {"Map": (glow, "RGB"), "Glow": g.color("Glow", 0, 0, 0)}))
    mode = settings.get("blend_mode")
    if leaf:
        eye = g.node(unreal.MaterialExpressionTruncateLWC)
        edit.connect_material_expressions(g.node(unreal.MaterialExpressionCameraPositionWS), "", eye, "")
        g.out(g.custom(FULL, {"A": (color, "A"), "Where": where, "Eye": eye, "Hang": hang}, Out.CMOT_FLOAT1), Property.MP_OPACITY_MASK)
    elif mode == unreal.BlendMode.BLEND_MASKED:
        g.out(color, Property.MP_OPACITY_MASK, "A")
    elif mode == unreal.BlendMode.BLEND_TRANSLUCENT:
        g.out(g.custom("return A * Share;", {"A": (color, "A"), "Share": g.number("Share", 1.0)}, Out.CMOT_FLOAT1), Property.MP_OPACITY)
    return g.done()


def make_masters():
    plain = {k: picture(HERE.parent / "Plain" / f"T_Plain_{n}.png", f"{ROOT}/Materials", k) for k, n in (("color", "White"), ("rough", "Mask"), ("normal", "Flat"))}
    masked = dict(blend_mode=unreal.BlendMode.BLEND_MASKED, two_sided=True)
    made = {
        "solid": surface("M_Wonder", plain), "both": surface("M_WonderBothSides", plain, two_sided=True),
        "cut": surface("M_WonderCut", plain, opacity_mask_clip_value=.45, **masked),
        "leaf": surface("M_WonderLeaf", plain, True, opacity_mask_clip_value=.42, shading_model=unreal.MaterialShadingModel.MSM_TWO_SIDED_FOLIAGE, **masked),
        "clear": surface("M_WonderClear", plain, two_sided=True, blend_mode=unreal.BlendMode.BLEND_TRANSLUCENT),
    }
    g = Graph("M_WonderWater")
    drawn = g.custom(WAVES, {"UV": g.node(unreal.MaterialExpressionTextureCoordinate), "Time": g.node(unreal.MaterialExpressionTime), "Size": g.color("Size", 1, 1, 0), "Deep": g.color("Deep", .005, .06, .11), "Chop": g.number("Chop", .15)}, Normal=Out.CMOT_FLOAT3, Rough=Out.CMOT_FLOAT1)
    g.out(drawn, Property.MP_BASE_COLOR)
    g.out(drawn, Property.MP_NORMAL, "Normal")
    g.out(drawn, Property.MP_ROUGHNESS, "Rough")
    made["water"] = g.done()
    g = Graph("M_WonderBeam", two_sided=True, blend_mode=unreal.BlendMode.BLEND_ADDITIVE, shading_model=unreal.MaterialShadingModel.MSM_UNLIT)
    g.shine(g.custom(BEAM, {"UV": g.node(unreal.MaterialExpressionTextureCoordinate), "Facing": g.node(unreal.MaterialExpressionVertexNormalWS), "Eye": g.node(unreal.MaterialExpressionCameraVectorWS)}))
    made["beam"] = g.done()
    g = Graph("M_WonderFlame", two_sided=True, blend_mode=unreal.BlendMode.BLEND_ADDITIVE, shading_model=unreal.MaterialShadingModel.MSM_UNLIT)
    g.shine(g.custom(FLAME, {"UV": g.node(unreal.MaterialExpressionTextureCoordinate), "Time": g.node(unreal.MaterialExpressionTime), "Glow": g.number("Glow", 6.0)}))
    made["flame"] = g.done()
    made["fire"] = make_shapes(HERE.parent / "Plain" / "flame.gltf", f"{ROOT}/Materials/Flame", [("SM_Flame", made["flame"], dict(solid=False, clear=True))])["SM_Flame"]
    if not made["fire"]:
        raise RuntimeError("the flame's shape did not import")
    make_gates(made["solid"], plain)
    return made


def find_masters():
    """The masters that an earlier run made, or nothing if one is missing."""
    names = dict(solid="M_Wonder", both="M_WonderBothSides", cut="M_WonderCut", leaf="M_WonderLeaf", clear="M_WonderClear", water="M_WonderWater", flame="M_WonderFlame", beam="M_WonderBeam", fire="Flame/SM_Flame")
    made = {kind: unreal.load_asset(path) for kind, path in ((k, f"{ROOT}/Materials/{n}") for k, n in names.items()) if library.does_asset_exist(path)}
    return made if len(made) == len(names) and library.does_asset_exist(f"{ROOT}/Portals/MI_PortalGold") else None


def make_gates(stone, plain):
    """What the portals on Earth and the gates back look like. AZoomiesPortal looks for these names."""
    folder, unlit = f"{ROOT}/Portals", dict(two_sided=True, shading_model=unreal.MaterialShadingModel.MSM_UNLIT)
    g = Graph("M_Portal", blend_mode=unreal.BlendMode.BLEND_TRANSLUCENT, **unlit)
    uv, time = g.node(unreal.MaterialExpressionTextureCoordinate), g.node(unreal.MaterialExpressionTime)
    look = g.custom(WINDOW_LOOK, {
        "UV": uv, "Time": time, "Eye": g.node(unreal.MaterialExpressionCameraVectorWS), "Aspect": g.number("Aspect", 1.4),
        "Across": g.color("Across", 1, 0, 0), "Down": g.color("Down", 0, 0, -1), "Facing": g.color("Facing", 0, 1, 0)}, Out.CMOT_FLOAT2)
    seen = g.map("Picture", plain["color"], Sampler.SAMPLERTYPE_COLOR)
    if not edit.connect_material_expressions(look, "", seen, "UVs"):
        raise RuntimeError("M_Portal: the picture could not be connected")
    window = g.custom(WINDOW, {
        "UV": uv, "Time": time, "Picture": (seen, "RGB"), "Open": g.number("Open", 0.0), "Shown": g.number("Shown", 1.0),
        "Warm": g.color("Warm", .28, .92, .86), "Cool": g.color("Cool", 1, .78, .32)}, Alpha=Out.CMOT_FLOAT1)
    g.shine(window)
    g.out(window, Property.MP_OPACITY, "Alpha")
    portal = g.done()
    g = Graph("M_Shaft", blend_mode=unreal.BlendMode.BLEND_ADDITIVE, **unlit)
    g.shine(g.custom(SHAFT, {
        "UV": g.node(unreal.MaterialExpressionTextureCoordinate), "Time": g.node(unreal.MaterialExpressionTime),
        "Warm": g.color("Warm", .28, .92, .86), "Cool": g.color("Cool", 1, .78, .32), "Glow": g.number("Glow", .5)}))
    shaft = g.done()

    made = [instance(stone, folder, "MI_PortalGold", {"MetalBase": .55, "RoughBase": .34}, {"Paint": (.96, .62, .18), "Glow": (.20, .115, .02)}),
            instance(portal, folder, "MI_PortalHome", {"Shown": 0, "Open": 1}, {"Warm": (.25, .62, 1), "Cool": (.80, .95, 1)})]
    for wonder, (warm, cool) in SHINE.items():
        view = picture(HERE.parent / "Plain" / f"T_Portal_{wonder.title()}.jpg", folder, "color")
        colors = {"Warm": warm, "Cool": cool}
        made += [instance(portal, folder, f"MI_Portal_{wonder.title()}", colors=colors, maps={"Picture": view}),
                 instance(shaft, folder, f"MI_Shaft_{wonder.title()}", colors=colors)]
    for one in made:
        library.save_loaded_asset(one)


def instance(parent, folder, name, numbers=(), colors=(), maps=()):
    made = tools.create_asset(name, folder, unreal.MaterialInstanceConstant, unreal.MaterialInstanceConstantFactoryNew())
    if not made:
        raise RuntimeError(f"{name} could not be made")
    edit.set_material_instance_parent(made, parent)
    for key, value in dict(numbers).items():
        edit.set_material_instance_scalar_parameter_value(made, key, float(value))
    for key, value in dict(colors).items():
        edit.set_material_instance_vector_parameter_value(made, key, unreal.LinearColor(*value[:3], 1))
    for key, value in dict(maps).items():
        edit.set_material_instance_texture_parameter_value(made, key, value)
    edit.update_material_instance(made)
    return made


def dress(wonder, book, masters):
    """A material for each of the wonder's own, as two: with and without colour painted on the shape."""
    source, folder, made = ART / wonder, f"{ROOT}/{wonder.title()}", {}
    wanted = {(p["material"], p["tinted"]) for p in book["parts"]}
    for title, painted in sorted(wanted):
        m = book["materials"][title]
        name = title.replace("M_", "MI_", 1) + ("_Painted" if painted else "")
        if m["water"]:
            made[title, painted] = instance(masters["water"], f"{folder}/Materials", name, colors={"Deep": m["color"], "Size": (3, 3, 0)}, numbers={"Chop": .05})
            continue
        maps = {}
        for kind, key in (("color", "ColorMap"), ("normal", "NormalMap"), ("rough", "RoughMap"), ("glow", "GlowMap")):
            uri = f"stone/marble_{kind}.jpg" if title in MARBLE and kind != "glow" else m["maps"][kind]
            if uri:
                shared = uri.startswith("stone/")
                maps[key] = picture((ART if shared else source) / uri, f"{ROOT}/Stone" if shared else f"{folder}/Pictures", kind)
        numbers = {"HasCorner": painted, "RoughBase": ROUGH.get(title, m["rough"]), "MetalBase": m["metal"], "Steep": m["slope"], "Bronze": m["bronze"] and painted, "Shade": m["shade"] and painted, "Share": m["color"][3]}
        colors = {"Paint": (.90, .86, .79) if title in MARBLE else PAINT.get(title, m["color"]), "Glow": GLOW.get(title, m["glow"])}
        stone = m["stone"]
        if stone:
            numbers.update(Tile=stone["tile"], Macro=stone["macro"], Dust=stone["dust"], Moss=stone["moss"])
            colors["DustColour"] = stone["dustColor"]
        kind = "leaf" if m["leaf"] else {"MASK": "cut", "BLEND": "clear"}.get(m["mode"], "both" if m["sides"] == 2 else "solid")
        if kind == "leaf":
            del colors["Glow"]
            numbers["Hang"] = "Hanging" in title or "Curtains" in title
        if kind != "clear":
            del numbers["Share"]
        made[title, painted] = instance(masters[kind], f"{folder}/Materials", name, numbers, colors, maps)
    return made


# --- Shapes ----------------------------------------------------------------------

def make_shapes(source, folder, shapes):
    """Makes these shapes of a glTF file, each (name, material, what it is for), all at once on every core. Returns them by name."""
    wanted = []
    for name, look, what in shapes:
        one = unreal.ZoomiesWonderShape()
        for key, value in dict(name=name, look=look, **what).items():
            one.set_editor_property(key, value)
        wanted.append(one)
    trouble = unreal.ZoomiesWonderMaker.make_shapes(str(source), folder, wanted)
    if trouble:
        raise RuntimeError(trouble)
    return {name: unreal.load_asset(f"{folder}/{name}") for name, _, _ in shapes}


def bring_shapes(wonder, book, materials):
    shapes = []
    for part in book["parts"]:
        look = book["materials"][part["material"]]
        largest = max((abs(size) for row in part["places"] for size in wonder_places.place(row)[2]), default=1.0)
        what = dict(largest=largest, solid=not look["leaf"], leaf=bool(look["leaf"]), clear=look["mode"] == "BLEND", thin=look["sides"] == 2)
        shapes.append((part["name"], materials[part["material"], part["tinted"]], what))
    return make_shapes(ART / wonder / f"{wonder}-shapes.gltf", f"{ROOT}/{wonder.title()}/Shapes", shapes)


# --- The book --------------------------------------------------------------------

def vector(p):
    return unreal.Vector(*wonder_places.point(p))


def linear(rgb, times=1.0):
    return unreal.LinearColor(*(max(0.0, v) * times for v in rgb[:3]), 1)


def spot(row):
    at, turn, size, tint = wonder_places.place(row)
    return unreal.Transform(location=unreal.Vector(*at), rotation=unreal.Quat(*turn).rotator(), scale=unreal.Vector(*size)), tint


def write(wonder, book, shapes, masters):
    """Everything in its place, for AZoomiesWonder to build from while the game runs."""
    title = wonder.title()
    made = tools.create_asset(f"DA_{title}", f"{ROOT}/{title}", unreal.ZoomiesWonderBook, unreal.DataAssetFactory())
    if not made:
        raise RuntimeError(f"DA_{title} could not be made")
    for part in book["parts"]:
        if part["material"].endswith("_Beam"):                                # it turns with the lamp
            made.set_beam(shapes[part["name"]], masters["beam"])
            continue
        spots = [spot(row) for row in part["places"]]
        tints = [linear(tint or (1, 1, 1)) for _, tint in spots] if any(tint for _, tint in spots) else []
        made.add_part(shapes[part["name"]], [t for t, _ in spots], tints, not book["materials"][part["material"]]["leaf"])

    folder = f"{ROOT}/{title}/Materials"
    # Water: a flat sheet, one metre across before it is stretched.
    for index, e in enumerate(e for e in book["effects"] if e["name"] in WATER and e["box"]):
        low, high = e["box"]
        width, depth = high[0] - low[0], high[2] - low[2]
        look = instance(masters["water"], folder, f"MI_{title}_Water{index}", colors={"Deep": WATER[e["name"]], "Size": (width, depth, 0)})
        made.add_water(vector(((low[0] + high[0]) / 2, low[1], (low[2] + high[2]) / 2)), unreal.Vector2D(width, depth), look)

    if wonder in BEYOND:
        height, paint = BEYOND[wonder]
        made.set_beyond(height * 100.0, BEYOND_FROM.get(wonder, 0) * 100.0, instance(masters["solid"], folder, f"MI_{title}_Beyond", colors={"Paint": paint}))

    # Fires: a flame of three crossed sheets, and a light each.
    made.set_flame(masters["fire"], masters["flame"])
    for e in book["effects"]:
        if "uFoot" in e["values"] and "uSize" in e["values"]:
            (x, y, z), (wide, tall) = e["values"]["uFoot"], e["values"]["uSize"]
            made.add_fire(vector((x, y, z)), wide, tall)
            made.add_lamp(vector((x, y + tall * .45, z)), linear((1, .305, .055)), 6.0 * wide * tall, 600.0 * tall ** .5 + 1200.0, tall > 4, False)

    night, fog = wonder in NIGHT, book["fog"] or {"color": [.5, .55, .6], "density": .0005}
    for l in book["lights"]:
        if l["type"] == "DirectionalLight":
            pitch, yaw = wonder_places.aim(l["at"], l["target"])
            made.set_air(unreal.Rotator(roll=0.0, pitch=pitch, yaw=yaw), linear(l["color"]), l["intensity"] * (.26 if night else 1.6), linear(fog["color"], .04 if night else .25), fog["density"] * 12, night)
        elif l["type"] in ("PointLight", "SpotLight"):
            made.add_lamp(vector(l["at"]), linear(l["color"]), l["intensity"] * 4, l.get("distance", 50) * 100.0, False, l["type"] == "SpotLight")
    made.set_editor_property("made_from", print_of(wonder))
    return made


def clear(*folders):
    """Away with what was made before. As files: Unreal would load a whole wonder to delete it, and finish making it first."""
    for folder in folders:
        path = f"{ROOT}/{folder}"
        (HERE.parent / folder / "made.sum").unlink(missing_ok=True)
        if folder in ("Materials", "Portals") and library.does_directory_exist(path):
            library.delete_directory(path)                                        # these may be in use already
        for left in (HERE.parent / folder).rglob("*.uasset"):
            left.unlink(missing_ok=True)
        unreal.AssetRegistryHelpers.get_asset_registry().scan_paths_synchronous([path], force_rescan=True)


def made_from(wonder):
    """What a wonder was made from. It lies beside it as text: asking the book itself would load the whole wonder."""
    note = HERE.parent / wonder.title() / "made.sum"
    return note.read_text() if note.is_file() and library.does_asset_exist(f"{ROOT}/{wonder.title()}/DA_{wonder.title()}") else ""


def run():
    """Returns how many wonders are left for the next time. They take this computer some minutes each, so before the first flight (ZOOMIES_MINUTES,
    from start.sh) it makes only the one that the quest leads to, and the others after it. One that isn't made has no gate yet."""
    importlib.reload(wonder_places)
    there = ready()
    due = [w for w in there if made_from(w) != print_of(w)]
    if not there:
        unreal.log(f"Earth Zoomies: no wonders in {ART}, so their gates stay away")
        return
    masters = find_masters()
    wears = HERE.parent / "Materials" / "made.sum"
    if not masters or not wears.is_file() or wears.read_text() != str(BUILD):
        due = there                                                               # the materials change, so all that wear them do too
        clear(*(w.title() for w in WONDERS), "Portals", "Materials")
        masters = make_masters()
        wears.write_text(str(BUILD))
    due.sort(key=lambda w: w != FIRST)
    later = len(due) - 1 if os.environ.get("ZOOMIES_MINUTES") and len(due) > 1 else 0
    failed = []
    for wonder in due[:len(due) - later]:
        try:
            clear(wonder.title())
            book = json.loads((ART / wonder / f"{wonder}.json").read_text())
            missing = [uri for m in book["materials"].values() for uri in m["maps"].values() if uri and not ((ART if uri.startswith("stone/") else ART / wonder) / uri).is_file()]
            if missing:
                raise RuntimeError(f"{len(missing)} pictures are missing, such as {missing[0]}. Unzip the pack again")
            began = time.monotonic()
            unreal.log(f"Earth Zoomies: making {wonder}, {len(book['parts'])} shapes. This takes a few minutes")
            materials = dress(wonder, book, masters)
            shapes = bring_shapes(wonder, book, materials)
            made = write(wonder, book, shapes, masters)
            library.save_directory(f"{ROOT}/{wonder.title()}")
            library.save_loaded_asset(made)
            (HERE.parent / wonder.title() / "made.sum").write_text(print_of(wonder))
            unreal.log(f"Earth Zoomies: {wonder} is in")
            zoomies_runner.took(wonder, began)
        except Exception as problem:                                              # the others can still be made
            failed.append(f"{wonder}: {problem}")
            unreal.log_error(f"Earth Zoomies: {wonder} was not made: {problem}")
            clear(wonder.title())
        unreal.SystemLibrary.collect_garbage()
    if later:
        unreal.log(f"Earth Zoomies: wonders left to make: {later}")
    if failed:
        raise RuntimeError("; ".join(failed))
    return later
