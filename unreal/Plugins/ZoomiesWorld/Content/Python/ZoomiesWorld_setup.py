"""Makes the materials of homes, streets and roofs. Run by ZoomiesCore, see zoomies_runner.py.

The pictures in Art are the scans of the browser game (public/world/surfaces, tools/surfaces/bake.py): "colour", and "form" with the
slope to the right and up in red and green and the height in blue. A corner's colour is the paint of its own building, as sRGB bytes.
Texture coordinates are metres along and up the wall, or along the eave and up the roof.
"""
from pathlib import Path

import unreal
import zoomies_runner

VERSION = 6
HOME = "/ZoomiesWorld/Materials"
ART = Path(__file__).resolve().parents[2] / "Art"
EDIT = unreal.MaterialEditingLibrary

# Name in Art: metres that one picture covers, average colour, linear. From src/surfaces/catalog in the browser game.
SCANS = {
    "boards": (1.5, (0.0618, 0.0586, 0.0507)), "brick": (1.4, (0.2824, 0.1389, 0.0842)), "ashlar": (2.0, (0.2668, 0.2309, 0.1697)),
    "rubble": (1.7, (0.178, 0.1532, 0.1325)), "stucco": (1.8, (0.4335, 0.4283, 0.4096)), "cast": (4.0, (0.0911, 0.0847, 0.071)),
    "concrete": (2.4, (0.1579, 0.1368, 0.1018)), "broomed": (2.0, (0.1513, 0.113, 0.0738)), "asphalt": (2.0, (0.056, 0.0443, 0.0346)),
    "shingles": (2.0, (0.1095, 0.1028, 0.0951)), "slate": (3.0, (0.3026, 0.2583, 0.1973)), "clay": (2.5, (0.3171, 0.0849, 0.023)),
    "limestone": (1.23, (0.4992, 0.4806, 0.3497)), "soil": (1.0, (0.1848, 0.1468, 0.0786)),
}

# Every number has an f: a double stops the Mac's shader compiler.
START = """
float3 Paint = pow(max(Tint, 0.0f), 2.2f);
float3 Wear = lerp(float3(1.0f, 1.0f, 1.0f), clamp(Scan / Average, 0.25f, 2.6f), Share);
float Grey = dot(Wear, float3(0.3f, 0.59f, 0.11f));
Wear = lerp(float3(Grey, Grey, Grey), Wear, 0.55f);
float3 Colour = Paint * Wear;
float2 Lean = (Form.xy * 2.0f - 1.0f) * Depth;
float Rough = RoughBase;
"""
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
SEAMS = """
float Across = (frac(UV.x / 0.42f) - 0.5f) * 0.42f;
float Fine = max(fwidth(UV.x), 0.0001f);
float Clear = 1.0f - smoothstep(0.05f, 0.2f, Fine);
Lean.x += sign(Across) * 1.2f * (1.0f - smoothstep(0.010f, 0.016f + Fine, abs(Across))) * Clear;
"""
SPLASH = """
Colour *= lerp(float3(1.0f, 1.0f, 1.0f), float3(0.78f, 0.72f, 0.62f), 0.35f * saturate(1.0f - UV.y / 0.7f) * step(0.0f, UV.y));
"""
# Kinds of ground from skin.js in the corner's fourth number: 32 asphalt, 33 dirt, 36 and 38 concrete, 37 the street.
PAVING = """
float Kind = Kinds * 255.0f;
if ((Kind > 35.5f && Kind < 36.5f) || Kind > 37.5f)
{
    float Slab = abs(frac(UV.y / 1.5f) - 0.5f) * 1.5f;
    Colour *= 1.0f - 0.35f * smoothstep(0.735f, 0.747f, Slab) * (1.0f - smoothstep(0.02f, 0.08f, fwidth(UV.y)));
}
else Rough = 0.82f;
"""
# Fronts of city buildings are long enough for a file of their own.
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

# Material: scan, share of the scan's own colour, depth of its form, roughness, metal, and what is drawn on top.
SLOTS = {
    "Siding": ("stucco", 0.25, 0.25, 0.62, 0.0, SIDING + SPLASH), "Battens": ("stucco", 0.25, 0.25, 0.62, 0.0, BATTENS + SPLASH),
    "Shakes": ("shingles", 0.7, 0.8, 0.85, 0.0, ""), "Brick": ("brick", 0.85, 1.0, 0.86, 0.0, SPLASH), "Stone": ("ashlar", 0.85, 1.0, 0.86, 0.0, SPLASH),
    "Stucco": ("stucco", 0.8, 0.8, 0.88, 0.0, SPLASH), "Concrete": ("cast", 0.7, 0.8, 0.80, 0.0, ""), "Tile": ("stucco", 0.3, 0.2, 0.35, 0.0, ""),
    "Metal": ("stucco", 0.15, 0.1, 0.42, 0.6, ""), "Barn": ("boards", 0.8, 1.0, 0.80, 0.0, BATTENS), "Foundation": ("concrete", 0.7, 0.8, 0.88, 0.0, SPLASH),
    "Trim": ("stucco", 0.12, 0.12, 0.48, 0.0, ""), "Door": ("stucco", 0.10, 0.10, 0.42, 0.0, ""), "RoofShingle": ("shingles", 0.8, 1.0, 0.92, 0.0, SHINGLES),
    "RoofTile": ("clay", 0.6, 1.0, 0.80, 0.0, ""), "RoofMetal": ("stucco", 0.15, 0.1, 0.40, 0.7, SEAMS), "RoofFlat": ("concrete", 0.8, 0.7, 0.90, 0.0, ""),
    "Paving": ("asphalt", 0.7, 0.8, 0.86, 0.0, PAVING), "Soil": ("soil", 0.9, 1.0, 0.95, 0.0, ""),
}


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
    metres, average = SCANS[scan]
    uv = node(made, unreal.MaterialExpressionTextureCoordinate, -1100, 0)
    scaled = node(made, unreal.MaterialExpressionTextureCoordinate, -1100, 200, u_tiling=1.0 / metres, v_tiling=-1.0 / metres)
    tint = node(made, unreal.MaterialExpressionVertexColor, -1100, -200)
    pictures = []
    for y, kind, sampler in ((0, "colour", unreal.MaterialSamplerType.SAMPLERTYPE_COLOR), (300, "form", unreal.MaterialSamplerType.SAMPLERTYPE_LINEAR_COLOR)):
        one = node(made, unreal.MaterialExpressionTextureSample, -800, y, texture=textures[f"T_{scan}_{kind}"], sampler_type=sampler)
        join(scaled, "", one, "UVs")
        pictures.append(one)
    numbers = "".join(f"const float {key} = {value:.4f}f;\n" for key, value in (("Share", share), ("Depth", depth), ("RoughBase", rough)))
    numbers += "const float3 Average = float3({:.4f}f, {:.4f}f, {:.4f}f);\n".format(*average)
    drawn = custom(made, numbers + START + extra + END, {"UV": (uv, ""), "Tint": (tint, ""), "Kinds": (tint, "A"), "Scan": (pictures[0], "RGB"), "Form": (pictures[1], "RGB")})
    finish(made, drawn, metal)


def turned(made, source, y):
    """A direction in the world, as the surface sees it: along it, up it and out of it."""
    into = node(made, unreal.MaterialExpressionTransform, -800, y, transform_source_type=unreal.MaterialVectorCoordTransformSource.TRANSFORMSOURCE_WORLD, transform_type=unreal.MaterialVectorCoordTransform.TRANSFORM_TANGENT)
    join(source, "", into, "")
    return into


def facade(textures):
    made = material("Facade")
    tint = node(made, unreal.MaterialExpressionVertexColor, -1100, -200)
    inputs = {
        "UV": (node(made, unreal.MaterialExpressionTextureCoordinate, -1100, 0), ""), "More": (node(made, unreal.MaterialExpressionTextureCoordinate, -1100, 100, coordinate_index=1), ""),
        "Tint": (tint, ""), "Kinds": (tint, "A"), "Away": (node(made, unreal.MaterialExpressionPixelDepth, -800, 600), ""),
        "Look": (turned(made, node(made, unreal.MaterialExpressionCameraVectorWS, -1100, 200), 200), ""),
        "Sunward": (turned(made, node(made, unreal.MaterialExpressionSkyAtmosphereLightDirection, -1100, 300, light_index=0), 300), ""),
    }
    for index, (name, scan) in enumerate((("Brick", "brick"), ("Stone", "limestone"), ("Cast", "cast"))):
        for kind, sampler in (("colour", unreal.MaterialSamplerType.SAMPLERTYPE_COLOR), ("form", unreal.MaterialSamplerType.SAMPLERTYPE_LINEAR_COLOR)):
            inputs[name + kind.title()] = (node(made, unreal.MaterialExpressionTextureObject, -800, 800 + index * 100, texture=textures[f"T_{scan}_{kind}"], sampler_type=sampler), "")
    one = unreal.CustomMaterialOutputType.CMOT_FLOAT1
    finish(made, custom(made, FACADE, inputs, ("Metal", one), ("Shine", one), ("Occlusion", one)), "Metal", None, MP_SPECULAR="Shine", MP_AMBIENT_OCCLUSION="Occlusion")


def glass():
    made = material("Glass")
    uv = node(made, unreal.MaterialExpressionTextureCoordinate, -1100, 0)
    tint = node(made, unreal.MaterialExpressionVertexColor, -1100, -200)
    camera = node(made, unreal.MaterialExpressionCameraVectorWS, -1100, 200)
    turned = node(made, unreal.MaterialExpressionTransform, -800, 200, transform_source_type=unreal.MaterialVectorCoordTransformSource.TRANSFORMSOURCE_WORLD, transform_type=unreal.MaterialVectorCoordTransform.TRANSFORM_TANGENT)
    join(camera, "", turned, "")
    finish(made, custom(made, GLASS, {"UV": (uv, ""), "Tint": (tint, ""), "Kinds": (tint, "A"), "Look": (turned, "")}), 0.0, 1.0)


# The photograph shows what grows and lies where. Close by, a scan of soil breaks up its large pixels.
GROUND = """
float3 Photo = lerp(pow(max(Tint, 0.0f), 2.2f), Picture, HasPhoto);
float Close = 1.0f - smoothstep(1500.0f, 9000.0f, Away);
float Grain = dot(clamp(Scan / float3(0.1848f, 0.1468f, 0.0786f), 0.3f, 2.2f), float3(0.3f, 0.59f, 0.11f));
float Green = saturate((Photo.g - max(Photo.r, Photo.b)) * 12.0f + 0.5f);
float2 Lean = (Form.xy * 2.0f - 1.0f) * 0.8f * Close;
Normal = normalize(float3(Lean, 1.0f));
Roughness = 0.95f;
return saturate(Photo * lerp(1.0f, lerp(0.75f, 0.55f, Green) + lerp(0.25f, 0.45f, Green) * Grain, Close));
"""


def ground(textures):
    made = material("Ground")
    made.set_editor_property("tangent_space_normal", True)
    uv = node(made, unreal.MaterialExpressionTextureCoordinate, -1100, 0)
    # A tile is some two kilometres wide, in steps of its own width.
    scaled = node(made, unreal.MaterialExpressionTextureCoordinate, -1100, 200, u_tiling=1400.0, v_tiling=-1400.0)
    tint = node(made, unreal.MaterialExpressionVertexColor, -1100, -200)
    away = node(made, unreal.MaterialExpressionPixelDepth, -800, 600)
    has = node(made, unreal.MaterialExpressionScalarParameter, -800, 700, parameter_name="HasPhoto", default_value=0.0)
    photo = node(made, unreal.MaterialExpressionTextureSampleParameter2D, -800, -300, parameter_name="Photo",
                 texture=unreal.load_asset("/Engine/EngineResources/WhiteSquareTexture"), sampler_type=unreal.MaterialSamplerType.SAMPLERTYPE_COLOR)
    join(uv, "", photo, "UVs")
    inputs = {"Picture": (photo, "RGB"), "Tint": (tint, ""), "Away": (away, ""), "HasPhoto": (has, "")}
    for y, name, kind, sampler in ((0, "Scan", "colour", unreal.MaterialSamplerType.SAMPLERTYPE_COLOR), (300, "Form", "form", unreal.MaterialSamplerType.SAMPLERTYPE_LINEAR_COLOR)):
        one = node(made, unreal.MaterialExpressionTextureSample, -800, y, texture=textures[f"T_soil_{kind}"], sampler_type=sampler)
        join(scaled, "", one, "UVs")
        inputs[name] = (one, "RGB")
    finish(made, custom(made, GROUND, inputs), 0.0, 0.2)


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
Normal = float3(0.0f, 0.0f, 1.0f);
Roughness = 0.72f;
Opacity = Leaf.a;
float3 Colour = saturate(Leaf.rgb * Tone * 1.25f * lerp(0.45f, 1.0f, Tint.r));
Through = Colour * float3(1.02f, 1.04f, 0.50f) * 0.55f;
return Colour;
"""
FAR_TREE = LEAF_TINT + """
float4 Leaf = Texture2DSample(Sheet, SheetSampler, UV);
Normal = float3(0.0f, 0.0f, 1.0f);
Roughness = 0.85f;
Opacity = Leaf.a * 1.25f;
float3 Colour = saturate(Leaf.rgb * Tone * 1.35f);
Through = Colour * 0.35f;
return Colour;
"""
BARK = """
float Strip = floor(Tint.g * 255.0f / 32.0f + 0.5f);
float Across = abs(frac(UV.x * 0.5f) - 0.5f) * 2.0f;
float2 At = float2((Strip + 0.02f + 0.96f * Across) / 8.0f, -UV.y);
Normal = float3(0.0f, 0.0f, 1.0f);
Roughness = 0.92f;
return Texture2DSampleGrad(Sheet, SheetSampler, At, ddx(UV) / float2(8.0f, 1.0f), ddy(UV) / float2(8.0f, 1.0f)).rgb * lerp(0.45f, 1.0f, Tint.r);
"""


def tree(name, code, sheet, leaves):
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
    drawn = custom(made, code, inputs, ("Opacity", unreal.CustomMaterialOutputType.CMOT_FLOAT1), ("Through", unreal.CustomMaterialOutputType.CMOT_FLOAT3))
    for out, into in (("Opacity", unreal.MaterialProperty.MP_OPACITY_MASK), ("Through", unreal.MaterialProperty.MP_SUBSURFACE_COLOR)):
        if not EDIT.connect_material_property(drawn, out, into):
            raise RuntimeError(f"M_{name}: {out} could not be connected")
    finish(made, drawn, 0.0, 0.25)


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
float Angle = 0.4f, Long = 0.55f;
for (int Row = 0; Row < 9; Row++)
{
    float2 Way = float2(cos(Angle), sin(Angle));
    float Turn = 6.2832f / Long;
    // Deep water: long waves run faster.
    float Phase = dot(UV, Way) * Turn - sqrt(9.81f * Turn) * Seconds + float(Row) * 1.7f;
    Phase += 0.8f * sin(dot(UV, float2(-Way.y, Way.x)) * Turn * 0.37f + float(Row) * 2.1f);
    float Steep = 0.055f * lerp(1.0f, Strength, saturate(Long / 6.0f));
    float Clear = 1.0f - smoothstep(0.15f, 0.5f, Pixel / Long);
    Slope += Way * cos(Phase) * Steep * Clear;
    Lost += Steep * Steep * 0.5f * (1.0f - Clear);
    Angle += 2.399f;
    Long *= 1.62f;
}
Slope *= lerp(0.45f, 1.0f, Strength);
// Waves smaller than a pixel spread the light instead.
Roughness = clamp(0.05f + sqrt(Lost) * 1.6f, 0.05f, 0.34f);
Normal = normalize(float3(-Slope, 1.0f));
return lerp(float3(0.020f, 0.034f, 0.030f), float3(0.006f, 0.022f, 0.036f), Strength);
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


def water():
    made = material("Water")
    uv = node(made, unreal.MaterialExpressionTextureCoordinate, -1100, 0)
    tint = node(made, unreal.MaterialExpressionVertexColor, -1100, -200)
    time = node(made, unreal.MaterialExpressionTime, -1100, 200)
    finish(made, custom(made, WATER, {"UV": (uv, ""), "Tint": (tint, ""), "Seconds": (time, "")}), 0.0, 0.3)


# In the order of src/cars/catalog.js. The last five are painted with pictures.
CARS = ("sedan", "muscle", "coupe", "compact", "suv", "electric", "bus", "taxi", "pickup", "minivan", "wagon", "hatchback", "offroad")


def run():
    textures = {}
    for scan in sorted({values[0] for values in SLOTS.values()} | {"limestone"}):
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
        tree("TreeFar", FAR_TREE, texture("T_trees_far", True, "png"), True)
        task.enter_progress_frame(1, "Ground")
        ground(textures)
        task.enter_progress_frame(1, "Glass")
        glass()
        facade(textures)
        task.enter_progress_frame(1, "Wires and water")
        wire()
        water()
        task.enter_progress_frame(1, "Things in the street")
        copies("Enamel", ENAMEL)
        task.enter_progress_frame(1, "Cars")
        copies("CarPaint", CAR_PAINT, ("Coat", FLOAT), ("CoatRough", FLOAT), coat=True)
        car_glass()
        car_skins("CarSkin", CAR_SKIN, False, list(enumerate(CARS))[:8])
        car_skins("CarPanel", CAR_PANEL, True, list(enumerate(CARS))[8:])
