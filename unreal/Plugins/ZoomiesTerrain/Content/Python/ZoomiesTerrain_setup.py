"""Makes the material of the free ground: its photo, with moving water wherever the photo says water. Run by ZoomiesCore, see zoomies_runner.py."""
import unreal
import zoomies_runner

VERSION = 3
HOME = "/ZoomiesTerrain/Materials"
NAME = "M_RealGround"
EDIT = unreal.MaterialEditingLibrary
P = unreal.MaterialProperty

# Cesium hands over a picture for each tile, as Overlay0_Texture and so on, and says which of the mesh's coordinates
# belong to it. They count from the south, pictures from the north.
PLACE = """
float2 At = Index < 0.5f ? First : Index < 1.5f ? Second : Third;
At = At * Shift.zw + Shift.xy;
return float2(At.x, 1.0f - At.y);
"""
# The waves are those of M_Water in ZoomiesWorld_setup.py, which lies next to them, laid on the globe instead of a flat tile.
# Photo.a: how much of the pixel is water. The colours of sea and rivers come from Core/Photos.h.
# From far off the sea is round by itself: the mesh has too few triangles there, and each showed in the sun's glitter.
# The Earth's middle lies straight below the origin, nearly enough for that.
GROUND = """
float Off = length(Place - Eye) * 0.00001f;
float Far = smoothstep(4.0f, 40.0f, Off);
float3 Up = normalize(Upward);
// Seen from high above, the ice of Greenland showed the mesh's own grid.
Up = normalize(lerp(Up, normalize(Place + float3(0.0f, 0.0f, 637100000.0f)), smoothstep(600.0f, 3000.0f, Off)));
Normal = Up;
Roughness = 0.95f;
Shine = 0.2f;
float Wet = Alpha;
// Flat along the ground one sees walls, trees and their shade between the bright roofs, which the photo has from straight above.
float Along = 1.0f - saturate(abs(dot(normalize(Place - Eye), Up)));
float Town = saturate((min(Photo.r, Photo.b) - 0.07f) / 0.12f) * (1.0f - smoothstep(0.35f, 0.6f, Photo.g));
float3 Land = Photo * (1.0f - 0.5f * Along * Along * (0.35f + 0.65f * Town) * (1.0f - Far));
if (Wet < 0.02f) return Land;
Up = normalize(lerp(Up, normalize(Place + float3(0.0f, 0.0f, 637100000.0f)), Far * Wet));
Normal = Up;
float Strength = 0.35f + 0.65f * saturate((0.013f - Photo.r) / 0.006f);
float2 UV = Place.xy * 0.01f;
float2 Slope = float2(0.0f, 0.0f);
float Lost = 0.0f;
float Pixel = max(max(fwidth(UV.x), fwidth(UV.y)), 0.001f);
// Wind does not blow evenly: long wandering patches of rougher and smoother water, from smooth noise.
float Gust = 0.0f;
float2 Drift = float2(UV.x * 0.92f + UV.y * 0.39f, (UV.y * 0.92f - UV.x * 0.39f) * 2.3f) + float2(3.0f, 0.0f) * Seconds;
float Across = 260.0f;
for (int Patch = 0; Patch < 4; Patch++)
{
    float2 Spot = Drift / Across + float(Patch) * float2(17.3f, 5.9f);
    float2 Low = floor(Spot), Part = Spot - Low;
    Part = Part * Part * (3.0f - 2.0f * Part);
    float4 Four = frac(sin(float4(dot(Low, float2(12.7f, 31.1f)), dot(Low + float2(1.0f, 0.0f), float2(12.7f, 31.1f)), dot(Low + float2(0.0f, 1.0f), float2(12.7f, 31.1f)), dot(Low + 1.0f, float2(12.7f, 31.1f)))) * 4375.85f);
    Gust += (lerp(lerp(Four.x, Four.y, Part.x), lerp(Four.z, Four.w, Part.x), Part.y) - 0.5f) * (1.0f - smoothstep(0.1f, 0.4f, Pixel / Across));
    Across *= 2.6f;
}
// The homes' own water, near the player, has none: they come in slowly behind it.
float Bend = Gust * 5.0f;
Gust *= 0.8f * (1.0f - Far) * smoothstep(1.0f, 7.0f, Off);
float Angle = 0.4f, Long = 0.55f;
for (int Row = 0; Row < 9; Row++)
{
    float2 Way = float2(cos(Angle), sin(Angle));
    float Turn = 6.2832f / Long;
    float Phase = dot(UV, Way) * Turn - sqrt(9.81f * Turn) * Seconds + float(Row) * 1.7f;
    Phase += 0.8f * sin(dot(UV, float2(-Way.y, Way.x)) * Turn * 0.37f + float(Row) * 2.1f) + Bend * saturate(Long / 9.0f);
    float Steep = 0.055f * lerp(1.0f, Strength, saturate(Long / 6.0f));
    float Clear = 1.0f - smoothstep(0.15f, 0.5f, Pixel / Long);
    Slope += Way * cos(Phase) * Steep * Clear;
    Lost += Steep * Steep * 0.5f * (1.0f - Clear);
    Angle += 2.399f;
    Long *= 1.62f;
}
Slope *= lerp(0.45f, 1.0f, Strength) * (1.0f + 1.1f * Gust);
Normal = normalize(Up - float3(Slope * Wet, 0.0f));
Roughness = lerp(0.95f, clamp(0.05f + sqrt(Lost) * 1.6f * (1.0f + 0.9f * Gust), 0.05f, 0.34f) + 0.2f * smoothstep(1.0f, 60.0f, Off), smoothstep(0.3f, 0.7f, Wet));
Shine = lerp(0.2f, 0.3f, Wet);
return lerp(Land, Photo * (1.0f - 0.3f * Gust), Wet);
"""


def node(made, kind, x, y, **values):
    one = EDIT.create_material_expression(made, kind, x, y)
    for name, value in values.items():
        one.set_editor_property(name, value)
    return one


def join(one, out, other, into):
    if not EDIT.connect_material_expressions(one, out, other, into):
        raise RuntimeError(f"{one.get_name()}.{out} does not fit {other.get_name()}.{into}")


def fill(one, out, into):
    if not EDIT.connect_material_property(one, out, into):
        raise RuntimeError(f"{NAME}: {out or 'the result'} could not be connected")


def custom(made, y, code, kind, inputs, **more):
    names, outputs = [], []
    for name in inputs:
        one = unreal.CustomInput()
        one.set_editor_property("input_name", name)
        names.append(one)
    for name, of in more.items():
        one = unreal.CustomOutput()
        one.set_editor_property("output_name", name)
        one.set_editor_property("output_type", of)
        outputs.append(one)
    drawn = node(made, unreal.MaterialExpressionCustom, -400, y, code=code, output_type=kind, inputs=names, additional_outputs=outputs)
    for name, (one, out) in inputs.items():
        join(one, out, drawn, name)
    return drawn


def picture(made, y, overlay, corners):
    """The picture that Cesium gives for this overlay."""
    index = node(made, unreal.MaterialExpressionScalarParameter, -1500, y, parameter_name=f"{overlay}_TextureCoordinateIndex", default_value=0.0)
    shift = node(made, unreal.MaterialExpressionVectorParameter, -1500, y + 100, parameter_name=f"{overlay}_TranslationScale", default_value=unreal.LinearColor(0.0, 0.0, 1.0, 1.0))
    # The first output of a colour is only its first three numbers.
    four = node(made, unreal.MaterialExpressionAppendVector, -1300, y + 100)
    join(shift, "", four, "A")
    join(shift, "A", four, "B")
    place = custom(made, y, PLACE, unreal.CustomMaterialOutputType.CMOT_FLOAT2,
                   {**{name: (one, "") for name, one in zip(("First", "Second", "Third"), corners)}, "Index": (index, ""), "Shift": (four, "")})
    drawn = node(made, unreal.MaterialExpressionTextureSampleParameter2D, -800, y, parameter_name=f"{overlay}_Texture",
                 texture=unreal.load_asset("/Engine/EngineResources/Black"), sampler_type=unreal.MaterialSamplerType.SAMPLERTYPE_COLOR,
                 sampler_source=unreal.SamplerSourceMode.SSM_CLAMP_WORLD_GROUP_SETTINGS)
    join(place, "", drawn, "UVs")
    return drawn


def run():
    path = f"{HOME}/{NAME}"
    if unreal.EditorAssetLibrary.does_asset_exist(path):
        made = unreal.load_asset(path)
        EDIT.delete_all_material_expressions(made)
    else:
        made = unreal.AssetToolsHelpers.get_asset_tools().create_asset(NAME, HOME, unreal.Material, unreal.MaterialFactoryNew())
    if not made:
        raise RuntimeError(f"{NAME} could not be made")
    made.set_editor_property("tangent_space_normal", False)
    made.set_editor_property("blend_mode", unreal.BlendMode.BLEND_MASKED)

    corners = [node(made, unreal.MaterialExpressionTextureCoordinate, -1500, -400 + index * 100, coordinate_index=index) for index in range(3)]
    photo = picture(made, 0, "Overlay0", corners)
    hole = picture(made, 700, "Clipping", corners)
    # Near enough to the origin that nothing is lost: far from it there are no waves to see.
    place = node(made, unreal.MaterialExpressionWorldPosition, -1100, 300)
    short = node(made, unreal.MaterialExpressionTruncateLWC, -900, 300)
    join(place, "", short, "")
    eye = node(made, unreal.MaterialExpressionCameraPositionWS, -1100, 600)
    seen = node(made, unreal.MaterialExpressionTruncateLWC, -900, 600)
    join(eye, "", seen, "")
    up = node(made, unreal.MaterialExpressionVertexNormalWS, -900, 400)
    time = node(made, unreal.MaterialExpressionTime, -900, 500)
    three, one = unreal.CustomMaterialOutputType.CMOT_FLOAT3, unreal.CustomMaterialOutputType.CMOT_FLOAT1
    drawn = custom(made, 200, GROUND, three, {"Photo": (photo, "RGB"), "Alpha": (photo, "A"), "Place": (short, ""), "Eye": (seen, ""), "Upward": (up, ""), "Seconds": (time, "")},
                   Normal=three, Roughness=one, Shine=one)
    # The first output of a custom node has no name of its own in some versions.
    if not EDIT.connect_material_property(drawn, "return", P.MP_BASE_COLOR):
        fill(drawn, "", P.MP_BASE_COLOR)
    fill(drawn, "Normal", P.MP_NORMAL)
    fill(drawn, "Roughness", P.MP_ROUGHNESS)
    fill(drawn, "Shine", P.MP_SPECULAR)
    left = node(made, unreal.MaterialExpressionOneMinus, -400, 700)
    join(hole, "R", left, "")
    fill(left, "", P.MP_OPACITY_MASK)
    zoomies_runner.compile_material(made)
    unreal.EditorAssetLibrary.save_loaded_asset(made)
