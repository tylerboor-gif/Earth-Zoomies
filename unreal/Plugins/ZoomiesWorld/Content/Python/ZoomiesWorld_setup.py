"""Makes the materials of homes, streets and roofs. Run by ZoomiesCore, see zoomies_runner.py.

The pictures in Art are the scans of the browser game (public/world/surfaces, tools/surfaces/bake.py): "colour", and "form" with the
slope to the right and up in red and green and the height in blue. A corner's colour is the paint of its own building, as sRGB bytes.
Texture coordinates are metres along and up the wall, or along the eave and up the roof.
"""
from pathlib import Path

import unreal
import zoomies_runner

VERSION = 39
HOME = "/ZoomiesWorld/Materials"
ART = Path(__file__).resolve().parents[2] / "Art"
EDIT = unreal.MaterialEditingLibrary

# Name in Art: metres that one picture covers, from src/surfaces/catalog in the browser game. There every channel of every scan was brought to
# an average of .216, so what a scan says is how much lighter or darker, redder or bluer than usual a spot is.
SCANS = {"boards": 1.5, "brick": 1.4, "ashlar": 2.0, "rubble": 1.7, "stucco": 1.8, "cast": 4.0, "concrete": 2.4, "broomed": 2.0, "asphalt": 2.0, "shingles": 2.0, "slate": 3.0, "clay": 2.5, "limestone": 1.23, "soil": 1.0}

# Every number has an f: a double stops the Mac's shader compiler.
START = """
float3 Paint = pow(max(Tint, 0.0f), 2.2f);
float3 Wear = lerp(float3(1.0f, 1.0f, 1.0f), clamp(Scan / 0.216f, 0.25f, 2.6f), Share);
float Grey = dot(Wear, float3(0.3f, 0.59f, 0.11f));
Wear = lerp(float3(Grey, Grey, Grey), Wear, 0.55f);
float3 Colour = Paint * Wear;
float2 Lean = (Form.xy * 2.0f - 1.0f) * Depth;
float Rough = RoughBase;
"""
# Fired clay and house paint are a little quieter outdoors than their names suggest.
QUIET = "float3 Quiet = lerp(dot(Tint, float3(0.3f, 0.59f, 0.11f)) * float3(1.0f, 1.0f, 1.0f), Tint, 0.90f);\n"
# The mesh gives its own axes: x along the wall and y up it, as the pictures' slopes are written.
END = """
Normal = normalize(float3(Lean, 1.0f));
Roughness = saturate(Rough);
return saturate(Colour);
"""
SIDING = """
float Row = UV.y / 0.127f;
float At = frac(Row);
float Fine = max(fwidth(Row), 0.0001f);
float Clear = 1.0f - smoothstep(0.12f, 0.45f, Fine);
Lean.y += 0.13f * Clear;
Colour *= 1.0f - 0.62f * smoothstep(0.90f - Fine, 0.985f, At) * Clear;
float Id = frac(sin(floor(Row) * 12.9f) * 4375.5f);
float Joint = abs(frac(UV.x / 3.66f + Id * 5.0f) - 0.5f) * 3.66f;
Colour *= 1.0f - 0.25f * (1.0f - smoothstep(0.0015f, 0.004f, Joint)) * Clear;
Colour *= 1.0f + (Id - 0.5f) * 0.05f * Clear;
"""
BATTENS = """
float Across = (frac(UV.x / 0.405f) - 0.5f) * 0.405f;
float Fine = max(fwidth(UV.x), 0.0001f);
float Clear = 1.0f - smoothstep(0.04f, 0.16f, Fine);
Lean.x += sign(Across) * 0.9f * (1.0f - smoothstep(0.003f, 0.006f + Fine, abs(abs(Across) - 0.022f))) * Clear;
Colour *= 1.0f - 0.30f * step(0.022f, Across) * (1.0f - smoothstep(0.022f, 0.040f, Across)) * Clear;
"""
SHINGLES = """
float Course = floor(UV.y / 0.145f);
float Shift = frac(sin(Course * 78.2f) * 437.5f);
float Tab = frac(sin(dot(float2(floor(UV.x / 0.31f + Shift * 7.0f), Course), float2(12.98f, 78.23f))) * 4375.5f);
float Fine = max(fwidth(UV.y), 0.0001f);
float Clear = 1.0f - smoothstep(0.05f, 0.16f, Fine);
Colour *= 1.0f + (Tab - 0.5f) * 0.30f * Clear;
Colour *= 1.0f - 0.40f * smoothstep(0.86f, 0.98f, frac(UV.y / 0.145f)) * Clear;
"""
# The photo keeps the colour of every home's roof as one patch below the house. Taken at noon and exposed for lawns, every shingle comes out
# pale there. The curve gives back what 727 real roofs measured: 8, 12 and 20 hundredths of the light for dark, usual and pale ones. Green is a tree
# over the roof. Where place/photo.js has measured the roof against the street before it, the mesh has the true colour already and says so by Kinds.
ROOF_SEEN = """
float3 Seen = pow(max(Picture, 0.0f), 0.4545f);
float SeenGrey = max(dot(Seen, float3(0.3f, 0.59f, 0.11f)), 0.02f);
float Known = HasPhoto * (1.0f - step(0.5f, Kinds)) * (1.0f - smoothstep(0.0f, 0.05f, Seen.g - max(Seen.r, Seen.b))) * smoothstep(0.10f, 0.18f, SeenGrey);
Seen = lerp(Seen, float3(1.03f, 1.0f, 0.96f) * SeenGrey, saturate((Seen.b - max(Seen.r, Seen.g)) / SeenGrey * 6.0f) * 0.9f);
float3 Hue = clamp(Seen / SeenGrey, 0.6f, 1.5f);
"""
SEEN_SHINGLES = ROOF_SEEN + """
float3 Real = lerp(float3(1.0f, 1.0f, 1.0f), Hue, 0.9f) * clamp(0.12f + 0.48f * SeenGrey, 0.27f, 0.52f);
float3 Coat = lerp(Tint, Real, Known * 0.85f);
"""
# Barrels are red clay. Brown and grey tiles are flat.
SEEN_TILES = ROOF_SEEN + """
float3 Real = lerp(Seen, Tint * (0.4f + 0.9f * SeenGrey), 0.6f * step(0.30f, Tint.r - Tint.b));
float3 Coat = lerp(Tint, Real, Known * 0.85f);
"""
SEAMS = """
float Across = (frac(UV.x / 0.42f) - 0.5f) * 0.42f;
float Fine = max(fwidth(UV.x), 0.0001f);
float Clear = 1.0f - smoothstep(0.05f, 0.2f, Fine);
Lean.x += sign(Across) * 1.2f * (1.0f - smoothstep(0.010f, 0.016f + Fine, abs(Across))) * Clear;
"""
SPLASH = """
Colour *= lerp(float3(1.0f, 1.0f, 1.0f), float3(0.78f, 0.72f, 0.62f), 0.35f * saturate(1.0f - UV.y / 0.7f) * step(0.0f, UV.y));
"""
# Streets and sidewalks, and the fronts of city buildings, are long enough for files of their own.
PAVING = (Path(__file__).resolve().parent / "Paving.hlsl").read_text(encoding="utf-8")
FACADE = (Path(__file__).resolve().parent / "Facade.hlsl").read_text(encoding="utf-8")
# A room behind the pane: curtains, walls, a floor and a ceiling, found by following the line of sight.
GLASS = """
float2 Half = max(Tint.yz * 255.0f / 80.0f, 0.05f);
float Id = Tint.x, Kind = Kinds * 255.0f;
float3 Ray = normalize(-Look);
float Ahead = max(-Ray.z, 0.05f);
float2 Into = Ray.xy / Ahead;
float Pull = frac(Id * 23.7f), Cloth = 0.0f;
float2 Near = UV + Into * 0.10f;
float3 Fabric = lerp(float3(0.66f, 0.63f, 0.55f), float3(0.34f, 0.28f, 0.21f), step(0.62f, frac(Id * 3.7f)));
if (Kind < 0.5f)
{
    float Which = frac(Id * 7.31f);
    if (Which < 0.34f)
    {
        Cloth = step(Half.y * (1.0f - 2.0f * smoothstep(0.0f, 0.9f, Pull * 0.8f)), Near.y);
        Fabric *= 0.60f + 0.40f * lerp(frac(Near.y / 0.05f), 0.5f, smoothstep(0.01f, 0.04f, fwidth(UV.y)));
    }
    else if (Which < 0.90f)
    {
        Cloth = smoothstep(-0.012f, 0.012f, abs(Near.x) - Half.x * (0.38f + 0.34f * Pull));
        Fabric *= 0.74f + 0.26f * sin(Near.x * 62.0f) * (1.0f - smoothstep(0.02f, 0.06f, fwidth(UV.x)));
    }
}
float2 Wall = Half + float2(0.9f, Into.y > 0.0f ? 0.4f : 1.0f);
float2 Reach = (sign(Into) * Wall - UV) / (sign(Into) * max(abs(Into), 0.001f));
float Deep = min(3.5f, min(Reach.x, Reach.y));
float3 Room = Reach.y <= Deep + 0.001f ? (Into.y > 0.0f ? float3(0.34f, 0.33f, 0.30f) : float3(0.11f, 0.06f, 0.035f)) : lerp(float3(0.27f, 0.23f, 0.18f), float3(0.15f, 0.19f, 0.20f), step(0.6f, frac(Id * 41.0f)));
Room *= lerp(0.40f, 0.05f, smoothstep(0.1f, 2.6f, Deep));
if (Kind > 1.5f && Kind < 2.5f)
{
    float2 Lead = frac(UV / float2(0.19f, 0.26f) + 0.5f);
    float Hue = frac(sin(dot(floor(UV / float2(0.19f, 0.26f) + 0.5f), float2(41.3f, 289.1f))) * 7351.3f);
    Room = Hue < 0.3f ? float3(0.09f, 0.02f, 0.015f) : Hue < 0.6f ? float3(0.015f, 0.03f, 0.10f) : float3(0.10f, 0.065f, 0.015f);
    Room *= step(0.06f, min(Lead.x, Lead.y));
}
Normal = float3(0.0f, 0.0f, 1.0f);
Roughness = 0.045f;
return saturate(lerp(Room, Fabric * 0.42f, Cloth));
"""

# Luck and clouds for the materials below.
NOISE = """
struct FZoomiesNoise
{
    float Dice(float2 P) { return frac(sin(dot(P, float2(41.31f, 289.17f))) * 7351.317f); }
    float Cloud(float2 P)
    {
        float2 C = floor(P), F = frac(P);
        F = F * F * (3.0f - 2.0f * F);
        return lerp(lerp(Dice(C), Dice(C + float2(1.0f, 0.0f)), F.x), lerp(Dice(C + float2(0.0f, 1.0f)), Dice(C + float2(1.0f, 1.0f)), F.x), F.y);
    }
};
FZoomiesNoise Z;
"""
# Flat roofs. Kinds: covering * 64 + trust in the photo: gravel, white sheet, black felt, slabs. More: where the photo shows this spot.
ROOF_FLAT = NOISE + """
float Byte = floor(Kinds * 255.0f + 0.5f), Cover = floor(Byte / 64.0f), Trust = frac(Byte / 64.0f) * HasPhoto;
float Fine = max(length(fwidth(UV)), 0.0005f), Near = 1.0f - smoothstep(0.02f, 0.12f, Fine);
float3 Base = pow(max(Tint, 0.0f), 2.2f);
// The photo's own light and dark, but not its trees, and nothing darker than old tar.
float Grey = dot(Picture, float3(0.3f, 0.59f, 0.11f));
Trust *= 1.0f - smoothstep(0.0f, 0.05f, Picture.g - max(Picture.r, Picture.b));
float3 Seen = clamp(lerp(float3(Grey, Grey, Grey) * float3(1.02f, 1.0f, 0.97f), Picture, 0.65f) * 1.15f, 0.035f, 0.72f);
float3 Colour = lerp(Base, Seen, Trust * 0.85f);
float Wear = dot(clamp(Scan / 0.216f, 0.3f, 2.2f), float3(0.3f, 0.59f, 0.11f));
float2 Lean = (Form.xy * 2.0f - 1.0f) * 0.7f * Near;
float Rough = 0.93f, Stains = Z.Cloud(UV * 0.16f) * 0.6f + Z.Cloud(UV * 0.55f + 9.0f) * 0.4f;
if (Cover < 0.5f)
{
    // Gravel in tar, blown thin in places.
    float Stone = Z.Dice(floor(UV / 0.035f));
    Colour *= lerp(1.0f, 0.55f + 0.9f * Stone, 1.0f - smoothstep(0.008f, 0.04f, Fine)) * lerp(1.0f, Wear, 0.5f * Near);
    Colour *= lerp(1.08f, 0.62f, smoothstep(0.55f, 0.85f, Stains));
}
else if (Cover < 2.5f)
{
    // Sheets from the roll, laid side by side: white ones two metres wide, black felt one, patched where it leaked.
    float Wide = Cover < 1.5f ? 1.9f : 1.0f, Row = floor(UV.x / Wide), Seam = (0.5f - abs(frac(UV.x / Wide) - 0.5f)) * Wide, End = (0.5f - abs(frac(UV.y / 11.0f + Z.Dice(float2(Row, 3.0f))) - 0.5f)) * 11.0f;
    float Clear = 1.0f - smoothstep(0.04f, 0.30f, Fine);
    Colour *= 1.0f + (Z.Dice(float2(Row, floor(UV.y / 11.0f + Z.Dice(float2(Row, 3.0f))))) - 0.5f) * (Cover < 1.5f ? 0.07f : 0.30f) * Clear;
    Colour *= 1.0f - (Cover < 1.5f ? 0.30f : 0.45f) * (1.0f - smoothstep(0.02f, 0.05f + Fine, min(Seam, End))) * Clear * min(1.0f, 0.06f / Fine);
    Lean += float2(0.5f, 0.0f) * (1.0f - smoothstep(0.02f, 0.05f, Seam)) * Near;
    float Patch = step(0.90f, Z.Dice(floor(UV / float2(2.3f, 1.7f)) + 4.0f));
    Colour = lerp(Colour, Cover < 1.5f ? Colour * 1.10f : Colour * 0.62f, Patch * 0.7f);
    Colour *= lerp(1.0f, Wear, 0.25f * Near) * lerp(1.05f, Cover < 1.5f ? 0.60f : 0.72f, smoothstep(0.52f, 0.88f, Stains));
    Rough = Cover < 1.5f ? 0.55f : 0.80f;
}
else
{
    float2 Joint = 0.5f - abs(frac(UV / 0.6f) - 0.5f);
    Colour *= 1.0f + (Z.Dice(floor(UV / 0.6f)) - 0.5f) * 0.18f * (1.0f - smoothstep(0.1f, 0.5f, Fine));
    Colour *= 1.0f - 0.45f * (1.0f - smoothstep(0.01f, 0.03f + Fine, min(Joint.x, Joint.y) * 0.6f)) * (1.0f - smoothstep(0.02f, 0.15f, Fine));
    Colour *= lerp(1.0f, Wear, 0.5f * Near) * lerp(1.05f, 0.75f, smoothstep(0.55f, 0.9f, Stains));
}
// Even a new white roof is dusty.
Colour = min(Colour, float3(0.56f, 0.55f, 0.53f));
Normal = normalize(float3(Lean, 1.0f));
Roughness = Rough;
return saturate(Colour);
"""

# Sheet metal on roofs is painted, so it shines as paint does: as bare metal a red roof looked nearly black.
# Material: scan, share of the scan's own colour, depth of its form, roughness, metal, and what is drawn on top.
SLOTS = {
    "Siding": ("stucco", 0.25, 0.25, 0.62, 0.0, SIDING + SPLASH), "Battens": ("stucco", 0.25, 0.25, 0.62, 0.0, BATTENS + SPLASH),
    "Shakes": ("shingles", 0.7, 0.8, 0.85, 0.0, ""), "Brick": ("brick", 0.85, 1.0, 0.86, 0.0, SPLASH), "Stone": ("ashlar", 0.85, 1.0, 0.86, 0.0, SPLASH),
    "Stucco": ("stucco", 0.8, 0.8, 0.88, 0.0, SPLASH), "Concrete": ("cast", 0.7, 0.8, 0.80, 0.0, ""), "Tile": ("stucco", 0.3, 0.2, 0.35, 0.0, ""),
    "Metal": ("stucco", 0.15, 0.1, 0.42, 0.6, ""), "Barn": ("boards", 0.8, 1.0, 0.80, 0.0, BATTENS), "Foundation": ("concrete", 0.7, 0.8, 0.88, 0.0, SPLASH),
    "Trim": ("stucco", 0.12, 0.12, 0.48, 0.0, ""), "Door": ("stucco", 0.10, 0.10, 0.42, 0.0, ""), "RoofShingle": ("shingles", 0.8, 1.0, 0.92, 0.0, SHINGLES),
    "RoofTile": ("clay", 0.6, 1.0, 0.80, 0.0, ""), "RoofMetal": ("stucco", 0.15, 0.1, 0.45, 0.15, SEAMS),
    "Soil": ("soil", 0.9, 1.0, 0.95, 0.0, ""),
}

SEEN = {"RoofShingle": SEEN_SHINGLES, "RoofTile": SEEN_TILES}


def texture(name, colour, kind="jpg"):
    path = f"{HOME}/Scans/{name}"
    task = unreal.AssetImportTask()
    task.set_editor_property("filename", str(ART / f"{name}.{kind}"))
    task.set_editor_property("destination_path", f"{HOME}/Scans")
    task.set_editor_property("destination_name", name)
    task.set_editor_property("automated", True)
    task.set_editor_property("replace_existing", True)
    task.set_editor_property("save", False)
    unreal.AssetToolsHelpers.get_asset_tools().import_asset_tasks([task])
    found = unreal.load_asset(path)
    if not found:
        raise RuntimeError(f"{name}.{kind} could not be imported")
    found.set_editor_property("srgb", colour)
    found.set_editor_property("compression_settings", unreal.TextureCompressionSettings.TC_DEFAULT if colour else unreal.TextureCompressionSettings.TC_BC7)
    unreal.EditorAssetLibrary.save_loaded_asset(found)
    return found


def node(material, kind, x, y, **values):
    made = EDIT.create_material_expression(material, kind, x, y)
    for name, value in values.items():
        made.set_editor_property(name, value)
    return made


def join(one, out, other, into):
    if not EDIT.connect_material_expressions(one, out, other, into):
        raise RuntimeError(f"{one.get_name()}.{out} does not fit {other.get_name()}.{into}")


def custom(material, code, inputs, *more):
    outputs = []
    for name, kind in (("Normal", unreal.CustomMaterialOutputType.CMOT_FLOAT3), ("Roughness", unreal.CustomMaterialOutputType.CMOT_FLOAT1), *more):
        one = unreal.CustomOutput()
        one.set_editor_property("output_name", name)
        one.set_editor_property("output_type", kind)
        outputs.append(one)
    names = []
    for name in inputs:
        one = unreal.CustomInput()
        one.set_editor_property("input_name", name)
        names.append(one)
    made = node(material, unreal.MaterialExpressionCustom, -300, 0, code=code, output_type=unreal.CustomMaterialOutputType.CMOT_FLOAT3, inputs=names, additional_outputs=outputs)
    for name, (one, out) in inputs.items():
        join(one, out, made, name)
    return made


def material(name):
    path = f"{HOME}/M_{name}"
    if unreal.EditorAssetLibrary.does_asset_exist(path):
        made = unreal.load_asset(path)
        EDIT.delete_all_material_expressions(made)
    else:
        made = unreal.AssetToolsHelpers.get_asset_tools().create_asset(f"M_{name}", HOME, unreal.Material, unreal.MaterialFactoryNew())
    if not made:
        raise RuntimeError(f"M_{name} could not be made")
    return made


def finish(made, drawn, metal, specular=0.5, **more):
    """metal: a number, or the name of an output. more: other properties of the material and the outputs that fill them."""
    properties = unreal.MaterialProperty
    for into, out in more.items():
        if not EDIT.connect_material_property(drawn, out, getattr(properties, into)):
            raise RuntimeError(f"{made.get_name()}: {out} could not be connected")
    if isinstance(metal, str):
        if not EDIT.connect_material_property(drawn, metal, properties.MP_METALLIC):
            raise RuntimeError(f"{made.get_name()}: {metal} could not be connected")
        metal = None
    for out, into in (("return", properties.MP_BASE_COLOR), ("Normal", properties.MP_NORMAL), ("Roughness", properties.MP_ROUGHNESS)):
        # The first output of a custom node has no name of its own in some versions.
        if not EDIT.connect_material_property(drawn, out, into) and not (out == "return" and EDIT.connect_material_property(drawn, "", into)):
            raise RuntimeError(f"{made.get_name()}: {out} could not be connected")
    for value, into, y in ((metal, properties.MP_METALLIC, 300), (specular, properties.MP_SPECULAR, 380)):
        if value is None:
            continue
        EDIT.connect_material_property(node(made, unreal.MaterialExpressionConstant, -300, y, r=value), "", into)
    zoomies_runner.compile_material(made)
    unreal.EditorAssetLibrary.save_loaded_asset(made)


def solid(name, scan, share, depth, rough, metal, extra, textures):
    made = material(name)
    metres = SCANS[scan]
    uv = node(made, unreal.MaterialExpressionTextureCoordinate, -1100, 0)
    scaled = node(made, unreal.MaterialExpressionTextureCoordinate, -1100, 200, u_tiling=1.0 / metres, v_tiling=-1.0 / metres)
    tint = node(made, unreal.MaterialExpressionVertexColor, -1100, -200)
    pictures = []
    for y, kind, sampler in ((0, "colour", unreal.MaterialSamplerType.SAMPLERTYPE_COLOR), (300, "form", unreal.MaterialSamplerType.SAMPLERTYPE_LINEAR_COLOR)):
        one = node(made, unreal.MaterialExpressionTextureSample, -800, y, texture=textures[f"T_{scan}_{kind}"], sampler_type=sampler)
        join(scaled, "", one, "UVs")
        pictures.append(one)
    numbers = "".join(f"const float {key} = {value:.4f}f;\n" for key, value in (("Share", share), ("Depth", depth), ("RoughBase", rough)))
    inputs = {"UV": (uv, ""), "Tint": (tint, ""), "Kinds": (tint, "A"), "Scan": (pictures[0], "RGB"), "Form": (pictures[1], "RGB")}
    start = START
    if name in SEEN:
        inputs.update(photograph(made, node(made, unreal.MaterialExpressionTextureCoordinate, -1100, 100, coordinate_index=1)))
        start = SEEN[name] + START.replace("Tint", "Coat")
    if name in ("Siding", "Battens", "Shakes", "Brick", "Stone", "Stucco", "Barn"):
        start = START.replace("Tint", "Quiet").replace("float3 Paint", QUIET + "float3 Paint", 1)
    drawn = custom(made, numbers + start + extra + END, inputs)
    finish(made, drawn, metal)


def photograph(made, coordinates):
    """The tile's aerial photo, which the game hands to every tile's own copy of the material."""
    photo = node(made, unreal.MaterialExpressionTextureSampleParameter2D, -800, -300, parameter_name="Photo",
                 texture=unreal.load_asset("/Engine/EngineResources/WhiteSquareTexture"), sampler_type=unreal.MaterialSamplerType.SAMPLERTYPE_COLOR)
    join(coordinates, "", photo, "UVs")
    return {"Picture": (photo, "RGB"), "HasPhoto": (node(made, unreal.MaterialExpressionScalarParameter, -800, 700, parameter_name="HasPhoto", default_value=0.0), "")}


def flat_roof(textures):
    made = material("RoofFlat")
    uv = node(made, unreal.MaterialExpressionTextureCoordinate, -1100, 0)
    scaled = node(made, unreal.MaterialExpressionTextureCoordinate, -1100, 200, u_tiling=1.0 / 2.4, v_tiling=-1.0 / 2.4)
    tint = node(made, unreal.MaterialExpressionVertexColor, -1100, -200)
    inputs = {"UV": (uv, ""), "Tint": (tint, ""), "Kinds": (tint, "A"), **photograph(made, node(made, unreal.MaterialExpressionTextureCoordinate, -1100, 100, coordinate_index=1))}
    for y, name, kind, sampler in ((0, "Scan", "colour", unreal.MaterialSamplerType.SAMPLERTYPE_COLOR), (300, "Form", "form", unreal.MaterialSamplerType.SAMPLERTYPE_LINEAR_COLOR)):
        one = node(made, unreal.MaterialExpressionTextureSample, -800, y, texture=textures[f"T_concrete_{kind}"], sampler_type=sampler)
        join(scaled, "", one, "UVs")
        inputs[name] = (one, "RGB")
    finish(made, custom(made, ROOF_FLAT, inputs), 0.0, 0.35)


def paving(textures):
    made = material("Paving")
    tint = node(made, unreal.MaterialExpressionVertexColor, -1100, -200)
    inputs = {"UV": (node(made, unreal.MaterialExpressionTextureCoordinate, -1100, 0), ""), "More": (node(made, unreal.MaterialExpressionTextureCoordinate, -1100, 100, coordinate_index=1), ""),
              "Tint": (tint, ""), "Kinds": (tint, "A"), "Away": (node(made, unreal.MaterialExpressionPixelDepth, -800, 600), ""),
              # Centimetres from the middle of the tile, whose photo shows how pale the street is.
              "Spot": (node(made, unreal.MaterialExpressionLocalPosition, -800, 500), ""),
              "Air": (node(made, unreal.MaterialExpressionTextureObjectParameter, -800, 1100, parameter_name="Photo", texture=unreal.load_asset("/Engine/EngineResources/WhiteSquareTexture"),
                           sampler_type=unreal.MaterialSamplerType.SAMPLERTYPE_COLOR), "")}
    for index, (name, usual) in enumerate((("HasPhoto", 0.0), ("Wide", 190000.0), ("Deep", 190000.0))):
        inputs[name] = (node(made, unreal.MaterialExpressionScalarParameter, -800, 1200 + index * 80, parameter_name=name, default_value=usual), "")
    for index, (name, scan) in enumerate((("Road", "asphalt"), ("Slab", "broomed"))):
        for kind, sampler in (("colour", unreal.MaterialSamplerType.SAMPLERTYPE_COLOR), ("form", unreal.MaterialSamplerType.SAMPLERTYPE_LINEAR_COLOR)):
            inputs[name + kind.title()] = (node(made, unreal.MaterialExpressionTextureObject, -800, 800 + index * 100, texture=textures[f"T_{scan}_{kind}"], sampler_type=sampler), "")
    finish(made, custom(made, PAVING, inputs), 0.0, 0.35)


def turned(made, source, y):
    """A direction in the world, as the surface sees it: along it, up it and out of it."""
    into = node(made, unreal.MaterialExpressionTransform, -800, y, transform_source_type=unreal.MaterialVectorCoordTransformSource.TRANSFORMSOURCE_WORLD, transform_type=unreal.MaterialVectorCoordTransform.TRANSFORM_TANGENT)
    join(source, "", into, "")
    return into


def horizon(made):
    """The sky just above the horizon, on the side that a wall mirrors."""
    names = []
    for name in ("Look", "Out"):
        one = unreal.CustomInput()
        one.set_editor_property("input_name", name)
        names.append(one)
    way = node(made, unreal.MaterialExpressionCustom, -1000, 500, code="float3 Way = reflect(-Look, Out);\nWay.z = max(Way.z, 0.03f);\nreturn normalize(Way);", output_type=unreal.CustomMaterialOutputType.CMOT_FLOAT3, inputs=names)
    join(node(made, unreal.MaterialExpressionCameraVectorWS, -1200, 500), "", way, "Look")
    join(node(made, unreal.MaterialExpressionVertexNormalWS, -1200, 600), "", way, "Out")
    sky = node(made, unreal.MaterialExpressionSkyAtmosphereViewLuminance, -800, 500)
    join(way, "", sky, "")
    return sky


def facade(textures):
    made = material("Facade")
    tint = node(made, unreal.MaterialExpressionVertexColor, -1100, -200)
    inputs = {
        "UV": (node(made, unreal.MaterialExpressionTextureCoordinate, -1100, 0), ""), "More": (node(made, unreal.MaterialExpressionTextureCoordinate, -1100, 100, coordinate_index=1), ""),
        "Tint": (tint, ""), "Kinds": (tint, "A"), "Away": (node(made, unreal.MaterialExpressionPixelDepth, -800, 600), ""),
        "Look": (turned(made, node(made, unreal.MaterialExpressionCameraVectorWS, -1100, 200), 200), ""),
        "Sunward": (turned(made, node(made, unreal.MaterialExpressionSkyAtmosphereLightDirection, -1100, 300, light_index=0), 300), ""),
        "Sunlight": (node(made, unreal.MaterialExpressionSkyAtmosphereLightIlluminanceOnGround, -1100, 400, light_index=0), ""), "Horizon": (horizon(made), ""),
    }
    for index, (name, scan) in enumerate((("Brick", "brick"), ("Stone", "limestone"), ("Cast", "cast"))):
        for kind, sampler in (("colour", unreal.MaterialSamplerType.SAMPLERTYPE_COLOR), ("form", unreal.MaterialSamplerType.SAMPLERTYPE_LINEAR_COLOR)):
            inputs[name + kind.title()] = (node(made, unreal.MaterialExpressionTextureObject, -800, 800 + index * 100, texture=textures[f"T_{scan}_{kind}"], sampler_type=sampler), "")
    one = unreal.CustomMaterialOutputType.CMOT_FLOAT1
    finish(made, custom(made, FACADE, inputs, ("Metal", one), ("Shine", one), ("Occlusion", one), ("Glow", unreal.CustomMaterialOutputType.CMOT_FLOAT3)), "Metal", None, MP_EMISSIVE_COLOR="Glow", MP_SPECULAR="Shine", MP_AMBIENT_OCCLUSION="Occlusion")


def glass():
    made = material("Glass")
    uv = node(made, unreal.MaterialExpressionTextureCoordinate, -1100, 0)
    tint = node(made, unreal.MaterialExpressionVertexColor, -1100, -200)
    camera = node(made, unreal.MaterialExpressionCameraVectorWS, -1100, 200)
    turned = node(made, unreal.MaterialExpressionTransform, -800, 200, transform_source_type=unreal.MaterialVectorCoordTransformSource.TRANSFORMSOURCE_WORLD, transform_type=unreal.MaterialVectorCoordTransform.TRANSFORM_TANGENT)
    join(camera, "", turned, "")
    finish(made, custom(made, GLASS, {"UV": (uv, ""), "Tint": (tint, ""), "Kinds": (tint, "A"), "Look": (turned, "")}), 0.0, 1.0)


# The photograph shows what grows and lies where. Close by, a scan of soil breaks up its large pixels.
GROUND = NOISE + """
float3 Photo = lerp(pow(max(Tint, 0.0f), 2.2f), Picture, HasPhoto);
// Roofs are painted into the photo a little wider than their walls, and paving in the shade is blue. Beside a house that is bare soil. Pools are bright and more green.
float Bath = saturate((Photo.g - 0.20f) * 8.0f) * saturate((0.72f - Photo.r / max(Photo.g, 0.01f)) * 6.0f);
float Blue = saturate((Photo.b / max(max(Photo.r, Photo.g), 0.01f) - 0.95f) * 3.0f) * (1.0f - Bath) * HasPhoto;
Photo.b = lerp(Photo.b, min(Photo.b, Photo.g * 0.85f), (1.0f - Bath) * HasPhoto);
Photo = lerp(Photo, min(dot(Photo, float3(0.3f, 0.59f, 0.11f)), 0.16f) * float3(1.12f, 0.96f, 0.72f), Blue);
// Seen from afar a tile takes the tones of the satellite's land around it. Tones holds a quarter of the factor.
Photo *= lerp(float3(1.0f, 1.0f, 1.0f), Tones * 4.0f, HasTones * smoothstep(40000.0f, 180000.0f, Away));
// Far off the scan would show as a pattern, since it repeats.
float Close = 1.0f - smoothstep(800.0f, 3500.0f, Away);
float Grain = dot(clamp(Scan / 0.216f, 0.3f, 2.2f), float3(0.3f, 0.59f, 0.11f));
// Grass in deep shade is green too, only by less.
float Lead = Photo.g - max(Photo.r, Photo.b);
float Green = saturate(max(Lead * 16.0f, Lead / max(Photo.g, 0.02f) * 2.5f) + 0.25f);
// No lawn is that bright: pale gravel and snow with a hint of green.
Green *= 1.0f - smoothstep(0.26f, 0.38f, Photo.g);
float2 Lean = (Form.xy * 2.0f - 1.0f) * 0.8f * Close * (1.0f - 0.8f * Green);
float3 Colour = Photo * lerp(1.0f, 0.75f + 0.25f * Grain, Close * (1.0f - Green));
// Grass: tufts, blades that lie this way and that, and here and there a paler or thinner spot. Metres, near enough.
float2 Spot = UV * 1536.0f;
float Pixel = max(max(fwidth(Spot.x), fwidth(Spot.y)), 0.0002f);
if (Green > 0.01f && Pixel < 0.6f)
{
    float Tuft = saturate(0.5f + (Z.Cloud(Spot * 5.3f) + Z.Cloud(float2(Spot.x * 0.8f - Spot.y * 0.6f, Spot.y * 0.8f + Spot.x * 0.6f) * 7.9f) - 1.0f) * 0.7f), Patch = Z.Cloud(Spot * 0.7f + 31.0f), Way = Z.Cloud(Spot * 2.1f + 7.0f);
    Spot += (float2(Tuft, Z.Cloud(Spot * 5.3f + 19.0f)) - 0.5f) * 0.05f;
    // The noise lies on a grid, whose rows would show without this.
    Spot += (float2(Z.Cloud(Spot * 23.0f + 3.0f), Z.Cloud(Spot * 23.0f + 47.0f)) - 0.5f) * 0.045f;
    float2 One = float2(Spot.x * 0.94f + Spot.y * 0.34f, Spot.y * 0.94f - Spot.x * 0.34f), Two = float2(Spot.x * 0.57f - Spot.y * 0.82f, Spot.y * 0.57f + Spot.x * 0.82f);
    // Short strokes in two ways over each other. Long ones would look combed.
    float Blade = saturate(0.5f + (max(Z.Cloud(One * float2(97.0f, 61.0f)), Z.Cloud(Two * float2(113.0f, 71.0f) + 53.0f)) - 0.62f) * 1.25f + (Way - 0.5f) * 0.25f);
    float Fine = 1.0f - smoothstep(0.006f, 0.03f, Pixel), Mid = 1.0f - smoothstep(0.06f, 0.30f, Pixel), Wide = 1.0f - smoothstep(0.3f, 0.6f, Pixel);
    float Light = 1.0f + (Blade - 0.5f) * 0.85f * Fine + (Tuft - 0.5f) * 0.55f * Mid + (Patch - 0.5f) * 0.35f * Wide;
    float3 Leaf = Photo * max(Light, 0.18f) * lerp(float3(1.0f, 1.0f, 1.0f), lerp(float3(0.92f, 1.01f, 0.90f), float3(1.10f, 1.02f, 0.96f), Blade * Fine * 0.6f + Patch * 0.4f), Mid);
    // Between blades of grass that stand up it is darker.
    Leaf *= lerp(0.62f, 1.0f, smoothstep(400.0f, 2200.0f, Away));
    Colour = lerp(Colour, Leaf, Green);
    Lean += (float2(Blade, Tuft) - 0.5f) * float2(0.9f * Fine, 0.5f * Mid) * Green;
}
// Bare earth is strewn with old leaves and crumbs: dark between, each flake a tone of its own. Two layers, so no rows show.
// Only on dark ground: on pale dry hills they would be leopard spots.
float Shady = 1.0f - smoothstep(0.07f, 0.12f, dot(Photo, float3(0.3f, 0.59f, 0.11f)));
float Strewn = Shady * (1.0f - Green) * HasPhoto * smoothstep(0.001f, 0.010f, Photo.r - Photo.b) * (1.0f - smoothstep(0.06f, 0.30f, Pixel));
if (Strewn > 0.01f)
{
    float Litter = 0.72f + 0.35f * Z.Cloud(Spot * 1.9f + 11.0f);
    for (int Layer = 0; Layer < 2; Layer++)
    {
        float2 Place = float2(Spot.x * 0.83f + Spot.y * 0.56f, Spot.y * 0.83f - Spot.x * 0.56f);
        if (Layer == 1) Place = Spot + 17.3f;
        Place *= Layer == 1 ? 5.1f : 8.3f;
        float2 Home = floor(Place);
        float Luck = Z.Dice(Home), Turn = Z.Dice(Home + 3.7f) * 6.28f;
        float2 Off = frac(Place) - 0.5f - (float2(Z.Dice(Home + 9.1f), Luck) - 0.5f) * 0.36f;
        float2 Along = float2(Off.x * cos(Turn) + Off.y * sin(Turn), (Off.y * cos(Turn) - Off.x * sin(Turn)) * 1.9f);
        float Flake = 1.0f - smoothstep(0.24f, 0.36f, length(Along) + abs(Along.y) * 0.3f);
        Litter = lerp(Litter, 0.45f + 1.9f * Luck * Luck, Flake);
        Lean += (float2(Luck, frac(Luck * 7.0f)) - 0.5f) * Flake * Strewn * 0.7f;
    }
    Colour *= lerp(1.0f, Litter, Strewn);
}
// From further off it still is a rough floor, with drifts of leaves and damp hollows.
float Rough = Shady * (1.0f - Green) * HasPhoto * smoothstep(0.001f, 0.010f, Photo.r - Photo.b) * (1.0f - smoothstep(2500.0f, 9000.0f, Away));
if (Rough > 0.01f)
{
    float2 Askew = float2(Spot.x * 0.8f - Spot.y * 0.6f, Spot.y * 0.8f + Spot.x * 0.6f);
    float Drift = Z.Cloud(Askew * 1.3f + 5.0f) * 0.4f + Z.Cloud(Spot * 3.1f + 23.0f) * 0.35f + Z.Cloud(Askew * 7.7f + 61.0f) * 0.25f;
    Colour *= lerp(1.0f, 0.60f + 0.75f * smoothstep(0.2f, 0.8f, Drift), Rough);
}
// Between the buildings of a centre lie paved yards and squares. The photo shows them in the shade of towers, or the towers themselves.
float Paved = smoothstep(0.25f, 0.6f, Kinds) * (1.0f - smoothstep(0.45f, 0.75f, Green));
if (Paved > 0.0f)
{
    float2 Slab = UV * 1024.0f, Part = abs(frac(Slab) - 0.5f), Cell = floor(Slab);
    float Fine = max(max(fwidth(Slab.x), fwidth(Slab.y)), 0.0005f), Luck = frac(sin(dot(Cell, float2(41.31f, 289.17f))) * 7351.317f), Clear = 1.0f - smoothstep(0.1f, 0.6f, Fine);
    float3 Stone = float3(0.300f, 0.285f, 0.255f) * lerp(1.0f, 0.80f + 0.30f * Luck, Clear) * lerp(1.0f, 0.6f + 0.4f * Grain, Close);
    Stone *= 1.0f - 0.55f * saturate(0.5f + (max(Part.x, Part.y) - 0.494f) / Fine) * min(1.0f, 0.02f / Fine) * Clear;
    // Only a hint of the photograph: shade and cars in it would be stains on the slabs.
    Stone *= clamp(0.88f + dot(Photo, float3(0.3f, 0.59f, 0.11f)) * 0.5f, 0.88f, 1.12f);
    Colour = lerp(Colour, Stone, Paved);
    Lean *= 1.0f - 0.8f * Paved;
}
Normal = normalize(float3(Lean, 1.0f));
Roughness = 0.95f;
// ROCK
return saturate(Colour);
"""
# Steep ground is rock, just as that of the globe beyond the tile: ZoomiesTerrain's own code and scans.
CLIFFS = """
float3 RockUp = normalize(Upward), RockSpot = Place * 0.01f, RockX = ddx(Place) * 0.01f, RockY = ddy(Place) * 0.01f;
if (RockUp.z < 0.90f && Paved < 0.5f)
{
    float3 RockMean = lerp(Photo, Texture2DSampleGrad(Whole, WholeSampler, UV, float2(0.02f, 0.0f), float2(0.0f, 0.02f)).rgb, HasPhoto);
    float3 RockLand = lerp(Photo, Texture2DSampleGrad(Whole, WholeSampler, UV, float2(1.0f, 0.0f), float2(0.0f, 1.0f)).rgb, HasPhoto);
    // The mean of the whole tile's factors: a single one would make desert of a shaded wall in the woods.
    float3 RockTones = float3(0.0f, 0.0f, 0.0f);
    for (int Part = 0; Part < 4; Part++) RockTones += Texture2DSampleLevel(AllTones, AllTonesSampler, float2(Part % 2 == 0 ? 0.27f : 0.73f, Part < 2 ? 0.27f : 0.73f), 0.0f).rgb;
    RockLand *= lerp(float3(1.0f, 1.0f, 1.0f), RockTones, HasTones);
    RockMean *= lerp(float3(1.0f, 1.0f, 1.0f), Tones * 4.0f, HasTones);
    // SCANS
    Colour = lerp(Colour, RockColour, Rock);
    Normal = normalize(lerp(Normal, mul(Parameters.TangentToWorld, RockFacing), Rock));
}
"""


def ground(textures):
    made = material("Ground")
    made.set_editor_property("tangent_space_normal", True)
    uv = node(made, unreal.MaterialExpressionTextureCoordinate, -1100, 0)
    # A tile is some two kilometres wide, in steps of its own width.
    scaled = node(made, unreal.MaterialExpressionTextureCoordinate, -1100, 200, u_tiling=1400.0, v_tiling=-1400.0)
    tint = node(made, unreal.MaterialExpressionVertexColor, -1100, -200)
    away = node(made, unreal.MaterialExpressionPixelDepth, -800, 600)
    inputs = {"UV": (uv, ""), "Tint": (tint, ""), "Kinds": (tint, "A"), "Away": (away, ""), **photograph(made, uv)}
    for y, name, kind, sampler in ((0, "Scan", "colour", unreal.MaterialSamplerType.SAMPLERTYPE_COLOR), (300, "Form", "form", unreal.MaterialSamplerType.SAMPLERTYPE_LINEAR_COLOR)):
        one = node(made, unreal.MaterialExpressionTextureSample, -800, y, texture=textures[f"T_soil_{kind}"], sampler_type=sampler)
        join(scaled, "", one, "UVs")
        inputs[name] = (one, "RGB")
    tones = node(made, unreal.MaterialExpressionTextureSampleParameter2D, -800, -600, parameter_name="Tones",
                 texture=unreal.load_asset("/Engine/EngineResources/WhiteSquareTexture"), sampler_type=unreal.MaterialSamplerType.SAMPLERTYPE_COLOR)
    join(uv, "", tones, "UVs")
    inputs["Tones"] = (tones, "RGB")
    inputs["HasTones"] = (node(made, unreal.MaterialExpressionScalarParameter, -800, 800, parameter_name="HasTones", default_value=0.0), "")
    code, rock = GROUND, Path(__file__).resolve().parents[3] / "ZoomiesTerrain" / "Content" / "Python" / "Rock.hlsl"
    scans = [unreal.load_asset(f"/ZoomiesTerrain/Materials/T_Rock{name}") if unreal.EditorAssetLibrary.does_asset_exist(f"/ZoomiesTerrain/Materials/T_Rock{name}") else None for name in ("Beds", "Massive")]
    if rock.exists() and all(scans):
        code = GROUND.replace("// ROCK", CLIFFS.replace("// SCANS", rock.read_text()))
        for index, (name, scan) in enumerate(zip(("Beds", "Massive"), scans)):
            inputs[name] = (node(made, unreal.MaterialExpressionTextureObject, -800, 900 + 200 * index, texture=scan, sampler_type=unreal.MaterialSamplerType.SAMPLERTYPE_LINEAR_COLOR), "")
        for index, (name, parameter) in enumerate((("Whole", "Photo"), ("AllTones", "Tones"))):
            inputs[name] = (node(made, unreal.MaterialExpressionTextureObjectParameter, -800, 1300 + 400 * index, parameter_name=parameter, texture=unreal.load_asset("/Engine/EngineResources/WhiteSquareTexture"),
                                 sampler_type=unreal.MaterialSamplerType.SAMPLERTYPE_COLOR), "")
        inputs["Upward"] = (node(made, unreal.MaterialExpressionVertexNormalWS, -800, 1500), "")
        inputs["RockReach"] = (node(made, unreal.MaterialExpressionCollectionParameter, -800, 1450, collection=unreal.load_asset("/ZoomiesTerrain/Materials/MPC_Space"), parameter_name="RockReach"), "")
        place, short = node(made, unreal.MaterialExpressionWorldPosition, -1100, 1600), node(made, unreal.MaterialExpressionTruncateLWC, -800, 1600)
        join(place, "", short, "")
        inputs["Place"] = (short, "")
    finish(made, custom(made, code, inputs), 0.0, 0.2)


# Tone: how light and how warm the photograph shows this crown, and a number of its own.
LEAF_TINT = """
float3 Warm = lerp(float3(0.88f, 1.0f, 1.08f), float3(1.14f, 1.0f, 0.82f), Warmth);
float3 Tone = lerp(0.70f, 1.30f, Lightness) * Warm * (0.80f + 0.40f * frac(Seed * 31.7f));
Tone *= lerp(float3(0.84f, 0.97f, 1.12f), float3(1.08f, 1.02f, 0.86f), frac(Seed * 57.3f));
"""
# A card shows its twig several times, every other one mirrored. The corners say which twig of the sheet: see modelOf in place/trees.js.
LEAVES = LEAF_TINT + """
float Cell = floor(Tint.g * 255.0f / 16.0f + 0.5f);
float Times = max(1.0f, floor(Tint.b * 255.0f / 60.0f + 0.5f));
float2 Spot = UV * Times;
float2 Part = min(floor(Spot), Times - 1.0f);
float2 In = Spot - Part;
if (fmod(Part.x + Part.y, 2.0f) > 0.5f) In.x = 1.0f - In.x;
float2 At = (float2(fmod(Cell, 4.0f), floor(Cell / 4.0f)) + clamp(In, 0.004f, 0.996f)) * 0.25f;
float4 Leaf = Texture2DSampleGrad(Sheet, SheetSampler, At, ddx(UV) * Times * 0.17f, ddy(UV) * Times * 0.17f);
// Unreal turns the backs of cards around. A crown is lit as one round thing, so they keep the side they were given.
Normal = float3(0.0f, 0.0f, Side);
Roughness = 0.72f;
Opacity = Leaf.a;
// Blossom keeps its own colour.
float3 Fresh = lerp(float3(1.02f, 1.16f, 0.80f) * Tone * 1.65f, float3(2.2f, 2.9f, 2.9f), saturate((min(Leaf.r, Leaf.b) - Leaf.g) * 80.0f));
float3 Colour = saturate(Leaf.rgb * Fresh * lerp(0.45f, 1.0f, Tint.r));
Through = Colour * float3(1.10f, 1.12f, 0.45f) * 0.70f;
return Colour;
"""
# Bounce: 1 where Lumen carries the light. Our stand-ins for bounced light, which brighten shade, are off there, so the card's own shade would be too deep.
# Runs for each corner of a far tree's card. The sheet holds 36 pictures of each tree, taken from all around and from above, which lie on an
# octahedron. Gaze: where the eye is, seen from the tree, and for its shadow where the sun is. North is -y in Unreal and y on the sheet.
TURN = """
float3 Way = normalize(float3(Gaze.x, -Gaze.y, max(Gaze.z, 0.02f * length(Gaze))));
float3 Oct = Way / (abs(Way.x) + abs(Way.y) + abs(Way.z));
float2 Frame = clamp(floor((float2(Oct.x + Oct.y, Oct.x - Oct.y) * 0.5f + 0.5f) * 5.0f + 0.5f), 0.0f, 5.0f);
float2 Grid = Frame / 5.0f * 2.0f - 1.0f;
float2 Flat = float2(Grid.x + Grid.y, Grid.x - Grid.y) * 0.5f;
float3 Front = normalize(float3(Flat.x, Flat.y, 1.0f - abs(Flat.x) - abs(Flat.y)));
float3 Right = normalize(float3(-Front.y, Front.x, 0.0f));
float3 Above = cross(Front, Right);
float2 Edge = Corner * 2.0f - 1.0f;
float3 Out = Right * Edge.x + Above * Edge.y;
float Kind = floor(Tint.r * 255.0f + 0.5f);
Leaf = (float2(fmod(Kind, 4.0f), floor(Kind / 4.0f)) * 6.0f + Frame + float2(Edge.x, -Edge.y) * 0.498f + 0.5f) / 24.0f;
float Reach = abs(Raw.x);
// The picture's own axes, for the light. One is as long as the tree is tall, one as half the picture is.
Along = float3(Right.x, -Right.y, Right.z);
Upward = float3(Above.x, -Above.y, Above.z) * Reach * 0.01f;
Toward = float3(Front.x, -Front.y, Front.z);
// The card that throws the shadow stands behind the one that is seen, along the light, or half of every tree would lie in its own shade.
float3 Spot = Out * Reach - Way * (Shade * 0.65f * Reach);
return float3(Spot.x, -Spot.y, Spot.z + 50.0f) - Raw;
"""
FAR_TREE = LEAF_TINT + """
float4 Leaf = Texture2DSample(Sheet, SheetSampler, UV);
// How each leaf lies, how open it is to the sky, and how far it stands out of the picture.
float4 Shape = Texture2DSample(Form, FormSampler, UV);
float Tall = length(Along), Half = length(Upward);
float3 East = Along / Tall, Above = Upward / Half, Front = normalize(Toward);
float2 Slant = Shape.xy * 2.0f - 1.0f, Edge = (frac(UV * 24.0f) - 0.5f) / 0.498f;
Normal = normalize(East * Slant.x + Above * Slant.y + Front * sqrt(saturate(1.0f - dot(Slant, Slant))));
// A card has no crown to throw shade into itself, so the way of the sun through the leaves is worked out, in a ball as large as the crown.
float3 Spot = (East * Edge.x - Above * Edge.y) * Half / Tall + Front * (Shape.a * 2.0f - 1.0f) - float3(0.0f, 0.0f, 0.1f);
float Size = Half / Tall * 0.72f, Mid = dot(Spot, Sun), Path = max(0.0f, sqrt(max(Mid * Mid - dot(Spot, Spot) + Size * Size, 0.0f)) - Mid) / Size;
float Shady = lerp(0.45f, 1.0f, Shape.b) * lerp(0.30f, 1.0f, exp(-1.4f * Path));
Roughness = 0.85f;
Opacity = Leaf.a * 1.25f;
float3 Fresh = lerp(float3(1.02f, 1.16f, 0.80f) * Tone * 1.50f, float3(2.2f, 2.9f, 2.9f), saturate((min(Leaf.r, Leaf.b) - Leaf.g) * 80.0f));
float3 Colour = saturate(Leaf.rgb * Fresh * clamp(Shady * lerp(1.7f, 2.1f, Bounce), 0.5f, 1.3f));
// Toward the sun a wood glows, since light comes through its uppermost leaves.
Through = Colour * float3(1.10f, 1.12f, 0.45f) * 0.85f;
return Colour;
"""
# Blades of grass take the colour of the lawn they stand on. Tint: the blade's own tone, how dry it is, how high up its root this is.
GRASS = """
float2 Here = float2(Spot.x / Wide + 0.5f, Spot.y / Deep + 0.5f);
float3 Lawn = lerp(float3(0.112f, 0.162f, 0.051f), Texture2DSample(Air, AirSampler, Here).rgb, HasPhoto);
Lawn.b = min(Lawn.b, Lawn.g * 0.65f);
float Up = Tint.b;
float3 Colour = Lawn * lerp(0.42f, 1.32f, Up) * (0.45f + Tint.r * 0.95f) * lerp(float3(0.95f, 1.02f, 0.90f), float3(1.10f, 1.04f, 0.96f), Up);
Colour = lerp(Colour, Lawn * float3(1.75f, 1.30f, 1.25f), Tint.g * Tint.g * 0.7f * Up);
Normal = float3(0.0f, 0.0f, Side);
Roughness = 0.80f;
Through = saturate(Colour * float3(0.50f, 0.58f, 0.22f)) * Up;
return saturate(Colour);
"""
SINK = """
return float3(0.0f, 0.0f, -9.0f * Tint.b * smoothstep(0.60f, 1.0f, length(Place) / max(Reach, 1.0f)));
"""
BARK = """
float Strip = floor(Tint.g * 255.0f / 32.0f + 0.5f);
float Across = abs(frac(UV.x * 0.5f) - 0.5f) * 2.0f;
float2 At = float2((Strip + 0.02f + 0.96f * Across) / 8.0f, -UV.y);
Normal = float3(0.0f, 0.0f, 1.0f);
Roughness = 0.92f;
return Texture2DSampleGrad(Sheet, SheetSampler, At, ddx(UV) / float2(8.0f, 1.0f), ddy(UV) / float2(8.0f, 1.0f)).rgb * lerp(0.45f, 1.0f, Tint.r);
"""


def turn_to_viewer(made, uv, tint):
    """Has the one card of a far tree face whoever looks. Returns where on the sheet a pixel lies, and the picture's axes in the world."""
    world, single = unreal.MaterialVectorCoordTransformSource.TRANSFORMSOURCE_WORLD, unreal.MaterialVectorCoordTransformSource.TRANSFORMSOURCE_INSTANCE

    def into(source, out, start, end, y):
        one = node(made, unreal.MaterialExpressionTransform, -1500, y, transform_source_type=start, transform_type=end)
        join(source, out, one, "")
        return one

    to_world, to_single = unreal.MaterialVectorCoordTransform.TRANSFORM_WORLD, unreal.MaterialVectorCoordTransform.TRANSFORM_INSTANCE
    raw = node(made, unreal.MaterialExpressionLocalPosition, -2300, 900, local_origin=unreal.LocalPositionOrigin.INSTANCE_PRE_SKINNING)
    place = node(made, unreal.MaterialExpressionWorldPosition, -2300, 1100, world_position_shader_offset=unreal.WorldPositionIncludedOffsets.WPT_CAMERA_RELATIVE_NO_OFFSETS)
    # The corner seen from the tree's foot, less the corner seen from the eye: the eye seen from the tree.
    gaze = node(made, unreal.MaterialExpressionSubtract, -1900, 1000)
    join(into(raw, "", single, to_world, 900), "", gaze, "A")
    join(place, "", gaze, "B")
    which = node(made, unreal.MaterialExpressionShadowReplace, -1700, 1000)
    join(gaze, "", which, "Default")
    join(node(made, unreal.MaterialExpressionSkyAtmosphereLightDirection, -1900, 1200, light_index=0), "", which, "Shadow")
    shade = node(made, unreal.MaterialExpressionShadowReplace, -1700, 1300)
    for value, name in ((0.0, "Default"), (1.0, "Shadow")):
        join(node(made, unreal.MaterialExpressionConstant, -1900, 1300 + value * 80, r=value), "", shade, name)
    given = {"Raw": raw, "Tint": tint, "Corner": uv, "Gaze": into(which, "", world, to_single, 1000), "Shade": shade}
    taken = []
    for name in given:
        one = unreal.CustomInput()
        one.set_editor_property("input_name", name)
        taken.append(one)
    made_too = []
    for name, kind in (("Leaf", unreal.CustomMaterialOutputType.CMOT_FLOAT2), *((name, unreal.CustomMaterialOutputType.CMOT_FLOAT3) for name in ("Along", "Upward", "Toward"))):
        one = unreal.CustomOutput()
        one.set_editor_property("output_name", name)
        one.set_editor_property("output_type", kind)
        made_too.append(one)
    turned_card = node(made, unreal.MaterialExpressionCustom, -1200, 1000, code=TURN, output_type=unreal.CustomMaterialOutputType.CMOT_FLOAT3, inputs=taken, additional_outputs=made_too)
    for name, one in given.items():
        join(one, "", turned_card, name)
    moved = into(turned_card, "", single, to_world, 1400)
    if not EDIT.connect_material_property(moved, "", unreal.MaterialProperty.MP_WORLD_POSITION_OFFSET):
        raise RuntimeError("M_TreeFar: the offset could not be connected")
    across = []
    for source, out, y in ((turned_card, "Leaf", 1000), *((into(turned_card, name, single, to_world, 1500 + 100 * index), "", 1500 + 100 * index) for index, name in enumerate(("Along", "Upward", "Toward")))):
        one = node(made, unreal.MaterialExpressionVertexInterpolator, -900, y)
        join(source, out, one, "VS")
        across.append((one, ""))
    return across


def tree(name, code, sheet, leaves, form=None):
    made = material(name)
    made.set_editor_property("used_with_instanced_static_meshes", True)
    uv = node(made, unreal.MaterialExpressionTextureCoordinate, -1100, 0)
    tint = node(made, unreal.MaterialExpressionVertexColor, -1100, -200)
    inputs = {"UV": (uv, ""), "Tint": (tint, ""), "Sheet": (node(made, unreal.MaterialExpressionTextureObject, -800, 0, texture=sheet), "")}
    if not leaves:
        finish(made, custom(made, code, inputs), 0.0, 0.2)
        return
    made.set_editor_property("blend_mode", unreal.BlendMode.BLEND_MASKED)
    made.set_editor_property("two_sided", True)
    made.set_editor_property("opacity_mask_clip_value", 0.42)
    made.set_editor_property("shading_model", unreal.MaterialShadingModel.MSM_TWO_SIDED_FOLIAGE)
    for index, (kind, usual) in enumerate((("Lightness", 0.5), ("Warmth", 0.5), ("Seed", 0.3))):
        inputs[kind] = (node(made, unreal.MaterialExpressionPerInstanceCustomData, -800, 200 + index * 100, data_index=index, const_default_value=usual), "")
    if code is FAR_TREE:
        made.set_editor_property("tangent_space_normal", False)
        inputs["UV"], inputs["Along"], inputs["Upward"], inputs["Toward"] = turn_to_viewer(made, uv, tint)
        inputs["Sun"] = (node(made, unreal.MaterialExpressionSkyAtmosphereLightDirection, -800, 700, light_index=0), "")
        inputs["Bounce"] = (node(made, unreal.MaterialExpressionScalarParameter, -800, 900, parameter_name="Bounce", default_value=0.0), "")
        inputs["Form"] = (node(made, unreal.MaterialExpressionTextureObject, -800, 800, texture=form, sampler_type=unreal.MaterialSamplerType.SAMPLERTYPE_LINEAR_COLOR), "")
        del inputs["Tint"]
    else:
        inputs["Side"] = (node(made, unreal.MaterialExpressionTwoSidedSign, -800, 500), "")
    drawn = custom(made, code, inputs, ("Opacity", unreal.CustomMaterialOutputType.CMOT_FLOAT1), ("Through", unreal.CustomMaterialOutputType.CMOT_FLOAT3))
    for out, into in (("Opacity", unreal.MaterialProperty.MP_OPACITY_MASK), ("Through", unreal.MaterialProperty.MP_SUBSURFACE_COLOR)):
        if not EDIT.connect_material_property(drawn, out, into):
            raise RuntimeError(f"M_{name}: {out} could not be connected")
    finish(made, drawn, 0.0, 0.25)


def grass():
    made = material("Grass")
    made.set_editor_property("used_with_instanced_static_meshes", True)
    made.set_editor_property("two_sided", True)
    made.set_editor_property("shading_model", unreal.MaterialShadingModel.MSM_TWO_SIDED_FOLIAGE)
    tint = node(made, unreal.MaterialExpressionVertexColor, -1100, -200)
    inputs = {"Tint": (tint, ""), "Side": (node(made, unreal.MaterialExpressionTwoSidedSign, -800, 500), ""),
              # Centimetres from the middle of the tile, not of the single copy.
              "Spot": (node(made, unreal.MaterialExpressionLocalPosition, -800, 600, local_origin=unreal.LocalPositionOrigin.PRIMITIVE), ""),
              "Air": (node(made, unreal.MaterialExpressionTextureObjectParameter, -800, 1100, parameter_name="Photo", texture=unreal.load_asset("/Engine/EngineResources/WhiteSquareTexture"),
                           sampler_type=unreal.MaterialSamplerType.SAMPLERTYPE_COLOR), "")}
    for index, (name, usual) in enumerate((("HasPhoto", 0.0), ("Wide", 190000.0), ("Deep", 190000.0))):
        inputs[name] = (node(made, unreal.MaterialExpressionScalarParameter, -800, 1200 + index * 80, parameter_name=name, default_value=usual), "")
    # Towards the last blades each one sinks into the ground, so that the lawn does not end in a line.
    names = {"Tint": tint, "Place": node(made, unreal.MaterialExpressionWorldPosition, -800, 1500, world_position_shader_offset=unreal.WorldPositionIncludedOffsets.WPT_CAMERA_RELATIVE_NO_OFFSETS),
             "Reach": node(made, unreal.MaterialExpressionScalarParameter, -800, 1600, parameter_name="Reach", default_value=2900.0, use_custom_primitive_data=True, primitive_data_index=0)}
    taken = []
    for name in names:
        one = unreal.CustomInput()
        one.set_editor_property("input_name", name)
        taken.append(one)
    sunk = node(made, unreal.MaterialExpressionCustom, -300, 1500, code=SINK, output_type=unreal.CustomMaterialOutputType.CMOT_FLOAT3, inputs=taken)
    for name, one in names.items():
        join(one, "", sunk, name)
    if not EDIT.connect_material_property(sunk, "", unreal.MaterialProperty.MP_WORLD_POSITION_OFFSET):
        raise RuntimeError("M_Grass: the offset could not be connected")
    drawn = custom(made, GRASS, inputs, ("Through", unreal.CustomMaterialOutputType.CMOT_FLOAT3))
    finish(made, drawn, 0.0, 0.2, MP_SUBSURFACE_COLOR="Through")


# Things that stand in many copies carry their own paint, as sRGB numbers. Where a corner's fourth number is 0 that paint shows.
ENAMEL = """
float3 Colour = pow(max(lerp(float3(Red, Green, Blue), Tint, Kinds), 0.0f), 2.2f);
Normal = float3(0.0f, 0.0f, 1.0f);
Roughness = 0.5f;
return saturate(Colour);
"""
# Cars, as src/cars/shaders.js draws them. Paint lies under a clear coat. Share: how much of the copy's paint shows.
CAR_PAINT = """
Normal = float3(0.0f, 0.0f, 1.0f);
Coat = smoothstep(0.12f, 0.45f, Kinds);
CoatRough = 0.06f;
Roughness = 0.45f;
return saturate(pow(max(Tint + float3(Red, Green, Blue) * Kinds, 0.0f), 2.2f) * 0.86f);
"""
CAR_SKIN = """
float2 Lean = (Shape.xy * 2.0f - 1.004f) * (1.0f - smoothstep(1200.0f, 3000.0f, Away));
Normal = normalize(float3(Lean, 1.0f));
Roughness = clamp(Shape.z, 0.06f, 1.0f);
Metal = Sheen;
Open = Tint.r;
return saturate(Skin);
"""
CAR_PANEL = """
Normal = float3(0.0f, 0.0f, 1.0f);
Roughness = clamp(Shape.z, 0.08f, 1.0f);
Metal = Shape.x;
Open = Tint.r;
Coat = smoothstep(0.12f, 0.45f, Sheen);
CoatRough = 0.06f;
return saturate(pow(max(pow(max(Skin, 0.0f), 0.4545f) + float3(Red, Green, Blue) * Sheen, 0.0f), 2.2f) * 0.86f);
"""
CAR_GLASS = """
float Rim = pow(1.0f - saturate(abs(dot(normalize(Look), float3(0.0f, 0.0f, 1.0f)))), 5.0f);
Normal = float3(0.0f, 0.0f, 1.0f);
Roughness = 0.03f;
Cover = lerp(0.42f, 1.0f, Rim);
return float3(0.012f, 0.014f, 0.015f);
"""
WIRE = """
Normal = float3(0.0f, 0.0f, 1.0f);
Roughness = 0.6f;
return pow(max(Tint, 0.0f), 2.2f);
"""
# A wire is never thinner than about a pixel, and gone where it would only be noise. Centimetres.
WIDEN = """
float Away = length(Place);
return Outward * (Away > 60000.0f ? -1.1f : max(0.0f, Away * 0.0004f - 1.1f));
"""
# Waves as the slopes of a few rows that cross each other, from ripples to long ones. Tint.r: how high they go. UV in metres.
WATER = """
float Strength = Tint.r;
float2 Slope = float2(0.0f, 0.0f);
float Lost = 0.0f;
float Pixel = max(max(fwidth(UV.x), fwidth(UV.y)), 0.001f);
// Wind bends the long rows here and there, or the sun's glitter seen from high up is a regular zigzag. The same as in ZoomiesTerrain_setup.py.
float Gust = 0.0f;
float2 Drift = float2(UV.x * 0.92f + UV.y * 0.39f, (UV.y * 0.92f - UV.x * 0.39f) * 2.3f) + float2(3.0f, 0.0f) * Seconds;
float Across = 260.0f;
for (int Patch = 0; Patch < 4; Patch++)
{
    float2 Spot = Drift / Across + float(Patch) * float2(17.3f, 5.9f);
    float2 Low = floor(Spot);
    float2 Part = Spot - Low;
    Part = Part * Part * (3.0f - 2.0f * Part);
    float4 Four = frac(sin(float4(dot(Low, float2(12.7f, 31.1f)), dot(Low + float2(1.0f, 0.0f), float2(12.7f, 31.1f)), dot(Low + float2(0.0f, 1.0f), float2(12.7f, 31.1f)), dot(Low + 1.0f, float2(12.7f, 31.1f)))) * 4375.85f);
    Gust += (lerp(lerp(Four.x, Four.y, Part.x), lerp(Four.z, Four.w, Part.x), Part.y) - 0.5f) * (1.0f - smoothstep(0.1f, 0.4f, Pixel / Across));
    Across *= 2.6f;
}
float Angle = 0.4f, Long = 0.55f;
for (int Row = 0; Row < 9; Row++)
{
    float2 Way = float2(cos(Angle), sin(Angle));
    float Turn = 6.2832f / Long;
    // Deep water: long waves run faster.
    float Phase = dot(UV, Way) * Turn - sqrt(9.81f * Turn) * Seconds + float(Row) * 1.7f;
    Phase += 0.8f * sin(dot(UV, float2(-Way.y, Way.x)) * Turn * 0.37f + float(Row) * 2.1f) + Gust * 5.0f * saturate(Long / 9.0f);
    float Steep = 0.055f * lerp(1.0f, Strength, saturate(Long / 6.0f)) * (Long > 4.0f ? saturate(Strength * 1.6f) : 1.0f);
    float Clear = 1.0f - smoothstep(0.15f, 0.5f, Pixel / Long);
    Slope += Way * cos(Phase) * Steep * Clear;
    Lost += Steep * Steep * 0.5f * (1.0f - Clear);
    Angle += 2.399f;
    Long *= 1.62f;
}
// Against the sun a pond with the waves of a lake would shine all over, like a dune.
Slope *= lerp(0.18f, 1.0f, Strength);
Lost *= Strength;
// Waves smaller than a pixel spread the light instead.
Roughness = clamp(0.05f + sqrt(Lost) * 1.6f, 0.05f, 0.34f);
Normal = normalize(float3(-Slope, 1.0f));
// From low over the water, the far side of a steep wave would mirror what lies under the horizon: dark, grainy holes in the sea.
// Real light bounces on from the next wave up into the sky, so the mirrored ray never points below the water. The same as in ZoomiesTerrain_setup.py.
float3 Seen = -normalize(Look);
float3 Ray = reflect(Seen, Normal);
Ray = normalize(float3(Ray.xy, 0.5f * (Ray.z + sqrt(Ray.z * Ray.z + 0.004f))));
Normal = normalize(Ray - Seen);
// A pool shows its painted floor, with the bright net that ripples cast on it.
float2 Net = UV * 2.6f + Slope * 6.0f;
float Bright = abs(sin(Net.x + 1.7f * sin(Net.y * 0.8f + Seconds * 0.9f)) + sin(Net.y * 1.1f + 1.3f * sin(Net.x * 0.7f - Seconds * 0.7f)));
float3 Pool = float3(0.075f, 0.36f, 0.42f) * (1.0f + 0.55f * pow(saturate(1.0f - Bright), 3.0f) * (1.0f - smoothstep(0.05f, 0.3f, Pixel)));
float3 Deep2 = lerp(float3(0.020f, 0.034f, 0.030f), float3(0.006f, 0.022f, 0.036f), Strength);
// Over pale sand the photograph shows the sea green and blue. That goes out from the shore and fades, or the shallows would end in a hard line.
float3 Under = Texture2DSample(Air, AirSampler, float2(UV.x * 100.0f / Wide + 0.5f, 0.5f - UV.y * 100.0f / Deep)).rgb;
// A pond or a river is as green or brown as its photograph, seen soft, and darker, since half of its light there is the sky.
float3 Still = Texture2DSampleLevel(Air, AirSampler, float2(UV.x * 100.0f / Wide + 0.5f, 0.5f - UV.y * 100.0f / Deep), 5.0f).rgb;
// Never brown all over, or from above it would be a muddy plate and no water.
Still.r = min(Still.r, Still.g * 0.78f);
Still.b = clamp(Still.b, Still.g * 0.72f, Still.g);
Deep2 = lerp(Deep2, Still * min(0.35f, 0.045f / max(dot(Still, float3(0.3f, 0.59f, 0.11f)), 0.001f)), HasPhoto * step(Strength, 0.9f));
// A mountain river as white as its gravel banks looked like a cloud lying in it.
Under *= lerp(min(1.0f, 0.13f / max(dot(Under, float3(0.3f, 0.59f, 0.11f)), 0.001f)), 1.0f, step(0.9f, Strength));
float Shoal = smoothstep(0.0f, 0.75f, Tint.b) * smoothstep(0.03f, 0.12f, min(Under.g, Under.b) - Under.r) * HasPhoto;
// The map's sea often reaches a little up the beach.
Shoal = max(Shoal, smoothstep(0.55f, 0.85f, Tint.b) * step(0.9f, Strength) * smoothstep(0.08f, 0.20f, Under.g) * HasPhoto);
// Where nothing of ours follows, the globe's dark sea goes on, and the pale shallows fade out towards it.
float2 Side = float2(UV.x * 100.0f / Wide, UV.y * 100.0f / Deep), Left = (0.5f - abs(Side)) * float2(Wide, Deep) / 16000.0f;
Shoal *= lerp(1.0f, smoothstep(0.0f, 1.0f, Left.x), Side.x > 0.0f ? OpenEast : OpenWest) * lerp(1.0f, smoothstep(0.0f, 1.0f, Left.y), Side.y > 0.0f ? OpenNorth : OpenSouth);
Roughness = lerp(Roughness, max(Roughness, 0.5f), Shoal * saturate((Under.r - Under.b) * 12.0f));
return lerp(lerp(Deep2, Under, Shoal), Pool, Tint.g);
"""


def instance_paint(made):
    return {name: (node(made, unreal.MaterialExpressionPerInstanceCustomData, -800, 700 + index * 100, data_index=index, const_default_value=0.35), "") for index, name in enumerate(("Red", "Green", "Blue"))}


FLOAT = unreal.CustomMaterialOutputType.CMOT_FLOAT1
CLEAR_COAT = {"MP_CUSTOM_DATA0": "Coat", "MP_CUSTOM_DATA1": "CoatRough"}


def copies(name, code, *more, coat=False):
    """A material without pictures for things that stand in many copies."""
    made = material(name)
    made.set_editor_property("used_with_instanced_static_meshes", True)
    if coat:
        made.set_editor_property("shading_model", unreal.MaterialShadingModel.MSM_CLEAR_COAT)
    tint = node(made, unreal.MaterialExpressionVertexColor, -1100, -200)
    drawn = custom(made, code, {"Tint": (tint, ""), "Kinds": (tint, "A"), **instance_paint(made)}, *more)
    finish(made, drawn, 0.0, 0.5, **(CLEAR_COAT if coat else {}))


def car_glass():
    made = material("CarGlass")
    made.set_editor_property("used_with_instanced_static_meshes", True)
    made.set_editor_property("blend_mode", unreal.BlendMode.BLEND_TRANSLUCENT)
    made.set_editor_property("translucency_lighting_mode", unreal.TranslucencyLightingMode.TLM_SURFACE_PER_PIXEL_LIGHTING)
    made.set_editor_property("two_sided", True)
    camera = node(made, unreal.MaterialExpressionCameraVectorWS, -1100, 200)
    turned = node(made, unreal.MaterialExpressionTransform, -800, 200, transform_source_type=unreal.MaterialVectorCoordTransformSource.TRANSFORMSOURCE_WORLD, transform_type=unreal.MaterialVectorCoordTransform.TRANSFORM_TANGENT)
    join(camera, "", turned, "")
    finish(made, custom(made, CAR_GLASS, {"Look": (turned, "")}, ("Cover", FLOAT)), 0.0, 0.5, MP_OPACITY="Cover")


def car_skins(name, code, coat, cars):
    """One material, and one with its own pictures for each of these cars, given as number and name."""
    made = material(name)
    made.set_editor_property("used_with_instanced_static_meshes", True)
    made.set_editor_property("two_sided", True)
    if coat:
        made.set_editor_property("shading_model", unreal.MaterialShadingModel.MSM_CLEAR_COAT)
    pictures = {number: {kind: texture(f"T_car_{car}_{kind}", kind == "colour") for kind in ("colour", "shape", "metal")} for number, car in cars}
    first = next(iter(pictures.values()))
    uv = node(made, unreal.MaterialExpressionTextureCoordinate, -1100, 0)
    tint = node(made, unreal.MaterialExpressionVertexColor, -1100, -200)
    inputs = {"Tint": (tint, "")}
    for y, into, kind, out in ((0, "Skin", "colour", "RGB"), (250, "Shape", "shape", "RGB"), (500, "Sheen", "metal", "R")):
        one = node(made, unreal.MaterialExpressionTextureSampleParameter2D, -800, y, parameter_name=kind, texture=first[kind],
                   sampler_type=unreal.MaterialSamplerType.SAMPLERTYPE_COLOR if kind == "colour" else unreal.MaterialSamplerType.SAMPLERTYPE_LINEAR_COLOR)
        join(uv, "", one, "UVs")
        inputs[into] = (one, out)
    if coat:
        inputs.update(instance_paint(made))
    else:
        inputs["Away"] = (node(made, unreal.MaterialExpressionPixelDepth, -800, 700), "")
    more = [("Metal", FLOAT), ("Open", FLOAT)] + ([("Coat", FLOAT), ("CoatRough", FLOAT)] if coat else [])
    finish(made, custom(made, code, inputs, *more), "Metal", 0.5, MP_AMBIENT_OCCLUSION="Open", **(CLEAR_COAT if coat else {}))
    for number, own in pictures.items():
        path = f"{HOME}/M_{name}_{number}"
        one = unreal.load_asset(path) if unreal.EditorAssetLibrary.does_asset_exist(path) else unreal.AssetToolsHelpers.get_asset_tools().create_asset(
            f"M_{name}_{number}", HOME, unreal.MaterialInstanceConstant, unreal.MaterialInstanceConstantFactoryNew())
        if not one:
            raise RuntimeError(f"M_{name}_{number} could not be made")
        EDIT.set_material_instance_parent(one, made)
        for kind, picture in own.items():
            EDIT.set_material_instance_texture_parameter_value(one, kind, picture)
        EDIT.update_material_instance(one)
        unreal.EditorAssetLibrary.save_loaded_asset(one)


def wire():
    made = material("Wire")
    tint = node(made, unreal.MaterialExpressionVertexColor, -1100, -200)
    place = node(made, unreal.MaterialExpressionWorldPosition, -800, 600, world_position_shader_offset=unreal.WorldPositionIncludedOffsets.WPT_CAMERA_RELATIVE_NO_OFFSETS)
    outward = node(made, unreal.MaterialExpressionVertexNormalWS, -800, 700)
    names = []
    for name in ("Place", "Outward"):
        one = unreal.CustomInput()
        one.set_editor_property("input_name", name)
        names.append(one)
    wider = node(made, unreal.MaterialExpressionCustom, -300, 600, code=WIDEN, output_type=unreal.CustomMaterialOutputType.CMOT_FLOAT3, inputs=names)
    join(place, "", wider, "Place")
    join(outward, "", wider, "Outward")
    if not EDIT.connect_material_property(wider, "", unreal.MaterialProperty.MP_WORLD_POSITION_OFFSET):
        raise RuntimeError("M_Wire: the offset could not be connected")
    finish(made, custom(made, WIRE, {"Tint": (tint, "")}), 0.0)


# Boards, canvas and lettering of shops. Kinds: 0 plain, 1 a letter, 2 stripes. More.x: which ink. The sheet says how far a spot lies from the edge
# of its letter.
SIGN = NOISE + """
float Kind = floor(Kinds * 255.0f + 0.5f), Which = floor(More.x + 0.5f);
float3 Ink = Which < 0.5f ? float3(0.93f, 0.92f, 0.88f) : Which < 1.5f ? float3(0.10f, 0.10f, 0.11f) : Which < 2.5f ? float3(0.88f, 0.82f, 0.66f) : Which < 3.5f ? float3(0.80f, 0.62f, 0.28f) : Which < 4.5f ? float3(0.70f, 0.12f, 0.10f) : Which < 5.5f ? float3(0.09f, 0.27f, 0.18f) : Which < 6.5f ? float3(0.10f, 0.17f, 0.36f) : float3(0.94f, 0.76f, 0.20f);
float3 Colour = Tint;
float Pixel = max(length(fwidth(UV)), 0.0001f);
Normal = float3(0.0f, 0.0f, 1.0f);
Roughness = 0.42f;
if (Kind > 0.5f && Kind < 1.5f)
{
    // One em is some 48 of the sheet's 4096 pixels, and the edge spreads over a tenth of it to both sides.
    float Edge = Texture2DSample(Sheet, SheetSampler, UV).r - 0.5f, Soft = max(Pixel * 4096.0f / 48.0f / 0.2f * 0.5f, 0.02f);
    float Letter = lerp(smoothstep(-Soft, Soft, Edge), 0.38f, smoothstep(1.0f, 2.5f, Soft));
    Colour = lerp(Colour, Ink, Letter);
    Roughness = lerp(0.42f, Which > 2.5f && Which < 3.5f ? 0.25f : 0.35f, Letter);
}
else if (Kind > 1.5f)
{
    float Wide = max(fwidth(UV.x), 0.001f), At = abs(frac(UV.x * 0.5f) - 0.5f) * 2.0f - 0.5f;
    Colour = lerp(Colour, Ink, lerp(saturate(At / Wide + 0.5f), 0.5f, smoothstep(0.6f, 1.5f, Wide)));
    Roughness = 0.85f;
}
else Colour *= 0.96f + 0.08f * Z.Cloud(UV * 3.0f);
return saturate(pow(max(Colour, 0.0f), 2.2f));
"""


def sign(sheet):
    made = material("Sign")
    tint = node(made, unreal.MaterialExpressionVertexColor, -1100, -200)
    finish(made, custom(made, SIGN, {"UV": (node(made, unreal.MaterialExpressionTextureCoordinate, -1100, 0), ""), "More": (node(made, unreal.MaterialExpressionTextureCoordinate, -1100, 100, coordinate_index=1), ""),
                                     "Tint": (tint, ""), "Kinds": (tint, "A"), "Sheet": (node(made, unreal.MaterialExpressionTextureObject, -800, 0, texture=sheet, sampler_type=unreal.MaterialSamplerType.SAMPLERTYPE_LINEAR_COLOR), "")}), 0.0, 0.5)


def water():
    made = material("Water")
    uv = node(made, unreal.MaterialExpressionTextureCoordinate, -1100, 0)
    tint = node(made, unreal.MaterialExpressionVertexColor, -1100, -200)
    time = node(made, unreal.MaterialExpressionTime, -1100, 200)
    inputs = {"UV": (uv, ""), "Tint": (tint, ""), "Seconds": (time, ""), "Look": (turned(made, node(made, unreal.MaterialExpressionCameraVectorWS, -1100, 300), 300), ""),
              "Air": (node(made, unreal.MaterialExpressionTextureObjectParameter, -800, 1100, parameter_name="Photo", texture=unreal.load_asset("/Engine/EngineResources/WhiteSquareTexture"),
                           sampler_type=unreal.MaterialSamplerType.SAMPLERTYPE_COLOR), "")}
    for index, (name, usual) in enumerate((("HasPhoto", 0.0), ("Wide", 190000.0), ("Deep", 190000.0), ("OpenWest", 0.0), ("OpenEast", 0.0), ("OpenNorth", 0.0), ("OpenSouth", 0.0))):
        inputs[name] = (node(made, unreal.MaterialExpressionScalarParameter, -800, 1200 + index * 80, parameter_name=name, default_value=usual), "")
    finish(made, custom(made, WATER, inputs), 0.0, 0.3)


# In the order of src/cars/catalog.js. The last five are painted with pictures.
CARS = ("sedan", "muscle", "coupe", "compact", "suv", "electric", "bus", "taxi", "pickup", "minivan", "wagon", "hatchback", "offroad")


def run():
    textures = {}
    for scan in sorted({values[0] for values in SLOTS.values()} | {"limestone", "asphalt", "broomed"}):
        for kind in ("colour", "form"):
            name = f"T_{scan}_{kind}"
            textures[name] = texture(name, kind == "colour")
    with unreal.ScopedSlowTask(len(SLOTS) + 6, "Making the materials of homes and streets") as task:
        for name, values in SLOTS.items():
            task.enter_progress_frame(1, name)
            solid(name, *values, textures)
        task.enter_progress_frame(1, "Trees")
        tree("Bark", BARK, texture("T_bark", True), False)
        tree("Leaves", LEAVES, texture("T_sprays", True, "png"), True)
        tree("TreeFar", FAR_TREE, texture("T_trees_far", True, "png"), True, texture("T_trees_far_form", False, "png"))
        task.enter_progress_frame(1, "Ground")
        grass()
        ground(textures)
        task.enter_progress_frame(1, "Glass")
        glass()
        facade(textures)
        flat_roof(textures)
        paving(textures)
        task.enter_progress_frame(1, "Wires and water")
        wire()
        water()
        sign(texture("T_letters", False, "png"))
        task.enter_progress_frame(1, "Things in the street")
        copies("Enamel", ENAMEL)
        task.enter_progress_frame(1, "Cars")
        copies("CarPaint", CAR_PAINT, ("Coat", FLOAT), ("CoatRough", FLOAT), coat=True)
        car_glass()
        car_skins("CarSkin", CAR_SKIN, False, list(enumerate(CARS))[:8])
        car_skins("CarPanel", CAR_PANEL, True, list(enumerate(CARS))[8:])
