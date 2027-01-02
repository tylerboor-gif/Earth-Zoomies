"""Makes the material of the free ground: its photo, moving water wherever the photo says water, and clouds as seen from space. And the stars, shooting ones too. Run by ZoomiesCore, see zoomies_runner.py."""
from pathlib import Path

import unreal
import zoomies_runner

VERSION = 19
HOME = "/ZoomiesTerrain/Materials"
NAME = "M_RealGround"
EDIT = unreal.MaterialEditingLibrary
P = unreal.MaterialProperty
ART = Path(__file__).resolve().parents[2] / "Art"

ROCK = (Path(__file__).resolve().parent / "Rock.hlsl").read_text()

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
// In a leafy suburb the trees hide roofs and streets the more, the flatter one looks. Without this a hard line showed where the
// homes' own trees begin. Leafy is what is greenish but not as green as a meadow, over some 40 metres; fields of corn and
// woods are as dark as treetops already, and bare land has no green.
// The gray roofs of Paris, London and Chicago lie so close to it that noise made every second block leafy, and the city a meadow.
// Over some 300 metres suburbs stay green and cities don't.
float Texels = length(ddx(PhotoUV)) * 256.0f / max(length(ddx(Place)) * 0.01f, 0.0001f);
float3 Mean = Texture2DSampleLevel(Whole, WholeSampler, PhotoUV, clamp(log2(max(40.0f * Texels, 0.0001f)), 0.0f, 3.5f)).rgb;
float Green = (Mean.g - max(Mean.r, Mean.b)) / (Mean.r + Mean.g + Mean.b + 0.02f);
float Leafy = smoothstep(-0.03f, 0.008f, Green) * (1.0f - 0.7f * smoothstep(0.06f, 0.14f, Green));
float3 Around = Texture2DSampleLevel(Whole, WholeSampler, PhotoUV, clamp(log2(max(320.0f * Texels, 0.0001f)), 0.0f, 5.5f)).rgb;
Leafy *= smoothstep(0.0f, 0.03f, (Around.g - max(Around.r, Around.b)) / (Around.r + Around.g + Around.b + 0.02f));
float Hidden = Leafy * (1.0f - exp(-1.0f * (1.0f / max(1.0f - Along, 0.06f) - 1.0f))) * (1.0f - smoothstep(40.0f, 200.0f, Off));
if (Hidden > 0.01f)
{
    // Single crowns some 10 metres wide, from smooth noise, as long as they are wider than a pixel.
    float2 Spot = Place.xy * 0.0011f;
    float Fine = 1.0f - smoothstep(0.25f, 0.8f, max(length(ddx(Spot)), length(ddy(Spot))));
    float Crown = 0.5f;
    if (Fine > 0.0f)
    {
        float2 Low = floor(Spot), Part = Spot - Low;
        Part = Part * Part * (3.0f - 2.0f * Part);
        Low = Low - 289.0f * floor(Low / 289.0f);
        float4 Four = frac(sin(float4(dot(Low, float2(12.7f, 31.1f)), dot(Low + float2(1.0f, 0.0f), float2(12.7f, 31.1f)), dot(Low + float2(0.0f, 1.0f), float2(12.7f, 31.1f)), dot(Low + 1.0f, float2(12.7f, 31.1f)))) * 4375.85f);
        Crown = lerp(0.5f, lerp(lerp(Four.x, Four.y, Part.x), lerp(Four.z, Four.w, Part.x), Part.y), Fine);
    }
    float3 Tops = (float3(0.029f, 0.045f, 0.019f) + 0.1f * Photo) * (0.5f + Crown);
    Land = lerp(Land, min(Land, Tops), saturate(lerp(Hidden, (Hidden - 1.0f + Crown) * 3.0f + 0.5f, 0.6f * Fine)) * step(0.02f, Hidden));
}
float3 RockX = ddx(Place) * 0.01f, RockY = ddy(Place) * 0.01f;
if (Off < 150.0f && Wet < 0.5f && Up.z < 0.90f)
{
    float3 RockMean = Texture2DSampleLevel(Whole, WholeSampler, PhotoUV, clamp(log2(max(30.0f * Texels, 0.0001f)), 0.0f, 4.0f)).rgb, RockUp = Up,
        RockLand = Texture2DSampleLevel(Whole, WholeSampler, PhotoUV, clamp(log2(max(1000.0f * Texels, 0.0001f)), 0.0f, 8.0f)).rgb, RockSpot = Place * 0.01f;
""" + ROCK + """
    Rock *= 1.0f - smoothstep(80.0f, 150.0f, Off);
    Land = lerp(Land, RockColour, Rock);
    Normal = normalize(lerp(Normal, RockFacing, Rock));
}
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
Gust *= 0.8f * (1.0f - Far) * smoothstep(3.0f, 10.0f, Off);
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
// From low over the water, the far side of a steep wave would mirror what lies under the horizon: dark, grainy holes in the sea.
// Real light bounces on from the next wave up into the sky, so the mirrored ray never points below the sea.
float3 Seen = normalize(Place - Eye);
float3 Ray = reflect(Seen, Normal);
float Rise = dot(Ray, Up);
Ray = normalize(Ray + Up * (0.5f * (Rise + sqrt(Rise * Rise + 0.004f)) - Rise));
Normal = normalize(lerp(Normal, normalize(Ray - Seen), Wet));
Roughness = lerp(0.95f, clamp(0.05f + sqrt(Lost) * 1.6f * (1.0f + 0.9f * Gust), 0.05f, 0.34f) + 0.2f * smoothstep(8.0f, 80.0f, Off), smoothstep(0.3f, 0.7f, Wet));
Shine = lerp(0.2f, 0.3f, Wet);
return lerp(Land, Photo * (1.0f - 0.3f * Gust), Wet);
"""
# Clouds as a satellite saw them, painted on the ground: only from far off, near by ZoomiesSky has real ones.
# AxisX to AxisZ are the Earth's own axes in the world's, Middle is its middle. AZoomiesGlobe sets them.
CLOUDS = """
float Off = length(Place - Eye) * 0.00001f;
float Show = smoothstep(60.0f, 700.0f, Off);
// The world's origin is the place he flies to. The clouds are open there, so that he sees it all the way down.
Show *= lerp(0.12f + 0.88f * smoothstep(80.0f, 500.0f, length(Place) * 0.00001f), 1.0f, smoothstep(1500.0f, 5000.0f, Off));
Normal = Facing;
Roughness = Rough;
Shine = Gloss;
if (Show < 0.005f) return Colour;
float3 Up = normalize(Place - Middle);
float Slant = saturate(abs(dot(normalize(Place - Eye), Up)));
float Mip = max(0.0f, log2(Off * 0.00017f / max(Slant, 0.2f)));
float3 Sun = ResolvedView.AtmosphereLightDirection[0].xyz;
float High = dot(Sun, Up);
float3 Side = Sun - Up * High;
// A cloud's shadow falls away from the sun, the further the lower it stands.
float3 Two[2] = { Up, normalize(Up + Side * 0.0025f / max(High, 0.25f)) };
float Seen[2];
for (int Look = 0; Look < 2; Look++)
{
    float3 Own = float3(dot(Two[Look], AxisX), dot(Two[Look], AxisY), dot(Two[Look], AxisZ));
    Seen[Look] = Texture2DSampleLevel(Map, MapSampler, float2(atan2(Own.y, Own.x) / 6.2832f + 0.5f, acos(clamp(Own.z, -1.0f, 1.0f)) / 3.14159f), Mip).r * Show;
}
float Cover = Seen[0];
// The side towards the sun is the brighter one.
Normal = normalize(lerp(Facing, Up, Cover) + Side * (Cover - Seen[1]) * 0.7f);
Roughness = lerp(Rough, 1.0f, Cover);
Shine = Gloss * (1.0f - Cover);
return lerp(Colour * (1.0f - 0.5f * Seen[1]), float3(0.80f, 0.81f, 0.82f), Cover);
"""
# From inside a sphere far behind the Earth. The sky is as bright as day wherever there is air, so they fade in above it.
STARS = """
float3 Way = normalize(Place - Eye);
float Clear = smoothstep(80.0f, 400.0f, length(Eye - Middle) * 0.00001f - 6371.0f);
float3 Own = float3(dot(Way, AxisX), dot(Way, AxisY), dot(Way, AxisZ));
float2 UV = float2(atan2(Own.y, Own.x) / 6.2832f + 0.5f, acos(clamp(Own.z, -1.0f, 1.0f)) / 3.14159f);
return float3(0.92f, 0.95f, 1.0f) * Texture2DSampleLevel(Map, MapSampler, UV, 0.0f).r * Clear * 3200.0f;
"""


# A flat picture that faces him. U runs to the head, Shape is its length in widths. Burst: 0 to 1 once he has caught it.
SHOOTING_STAR = """
float2 At = float2((UV.x - 1.0f) * Shape + 0.5f, UV.y - 0.5f) * 2.0f;
float Edge = smoothstep(0.0f, 0.15f, min(UV.y, 1.0f - UV.y)) * smoothstep(0.0f, 0.15f, min(UV.x, 1.0f - UV.x) * Shape);
if (Burst > 0.0f)
{
    float Far = length(At), Turn = atan2(At.y, At.x);
    float Rays = pow(abs(cos(Turn * 4.0f + 0.4f)), 24.0f) * exp(-3.5f * Far / sqrt(Burst)) * smoothstep(0.1f, 0.3f, Far);
    float Ring = exp(-pow((Far - 0.85f * sqrt(Burst)) * 14.0f, 2.0f)) * 0.25f;
    return (float3(1.0f, 0.75f, 0.4f) * (Rays * 1.5f + Ring)) * (Edge * Shown * 60000.0f);
}
float Back = saturate(-At.x / max(2.0f * Shape - 1.0f, 0.1f));
float Head = exp(-dot(At, At) * 60.0f) * 3.0f + exp(-dot(At, At) * 9.0f) * 0.35f;
float Thin = lerp(0.12f, 0.03f, Back);
float Tail = exp(-At.y * At.y / (Thin * Thin)) * pow(1.0f - Back, 2.0f) * step(At.x, 0.0f);
return (float3(1.0f, 0.88f, 0.7f) * Head + lerp(float3(1.0f, 0.75f, 0.45f), float3(1.0f, 0.3f, 0.08f), sqrt(Back)) * Tail) * (Edge * Shown * 60000.0f);
"""


def texture(name, kind, squeeze):
    task = unreal.AssetImportTask()
    for key, value in (("filename", str(ART / f"{name}.{kind}")), ("destination_path", HOME), ("destination_name", name),
                       ("automated", True), ("replace_existing", True), ("save", False)):
        task.set_editor_property(key, value)
    unreal.AssetToolsHelpers.get_asset_tools().import_asset_tasks([task])
    found = unreal.load_asset(f"{HOME}/{name}")
    if not found:
        raise RuntimeError(f"{name}.{kind} could not be imported")
    found.set_editor_property("srgb", False)
    found.set_editor_property("compression_settings", squeeze)
    # Its size is chosen in the material, which Unreal doesn't see.
    found.set_editor_property("never_stream", True)
    unreal.EditorAssetLibrary.save_loaded_asset(found)
    return found


# Where our homes have ground of their own, this one has holes. AZoomiesGlobe's UZoomiesHoles writes their corners, clockwise.
# The first Count.y of them are none: there the land stays, because what is to stand there hasn't come.
HOLES = 16
HOLE = """
if (Place.x < All.x || Place.y < All.y || Place.x > All.z || Place.y > All.w || abs(Place.z) > 3000000.0f) return 1.0f;
float4 First[%d] = { %s };
float4 Second[%d] = { %s };
[loop] for (int I = 0; I < int(Count.x + 0.5f); I++)
{
    float2 C[4] = { First[I].xy, First[I].zw, Second[I].xy, Second[I].zw };
    bool Inside = true;
    for (int K = 0; K < 4; K++)
    {
        float2 Way = C[(K + 1) %% 4] - C[K], To = Place.xy - C[K];
        Inside = Inside && Way.x * To.y - Way.y * To.x >= 0.0f;
    }
    if (Inside) return I < int(Count.y + 0.5f) ? 1.0f : 0.0f;
}
return 1.0f;
""" % (HOLES, ", ".join(f"A{i}" for i in range(HOLES)), HOLES, ", ".join(f"B{i}" for i in range(HOLES)))


def space():
    """Where the Earth lies in the world and where it has holes, for the materials. AZoomiesGlobe writes it."""
    path = f"{HOME}/MPC_Space"
    if unreal.EditorAssetLibrary.does_asset_exist(path):
        made = unreal.load_asset(path)
    else:
        made = unreal.AssetToolsHelpers.get_asset_tools().create_asset("MPC_Space", HOME, unreal.MaterialParameterCollection, unreal.MaterialParameterCollectionFactoryNew())
    if not made:
        raise RuntimeError("MPC_Space could not be made")
    # For a place at latitude and longitude 0, until the globe knows better.
    wanted = [("AxisX", (0, 0, 1)), ("AxisY", (1, 0, 0)), ("AxisZ", (0, -1, 0)), ("Middle", (0, 0, -637100000)), ("HoleCount", (0, 0, 0)), ("HoleAll", (0, 0, 0)), ("RockReach", (1, 0, 0))]
    wanted += [(f"Hole{side}{index}", (0, 0, 0)) for side in "AB" for index in range(HOLES)]
    if len(made.get_editor_property("vector_parameters")) == len(wanted):
        return made
    numbers = []
    for name, value in wanted:
        one = unreal.CollectionVectorParameter()
        one.set_editor_property("parameter_name", name)
        one.set_editor_property("default_value", unreal.LinearColor(*value, 0))
        numbers.append(one)
    made.set_editor_property("vector_parameters", numbers)
    unreal.EditorAssetLibrary.save_loaded_asset(made)
    return made


def axes(made, collection, y):
    drawn = {}
    for index, name in enumerate(("AxisX", "AxisY", "AxisZ", "Middle")):
        one = node(made, unreal.MaterialExpressionCollectionParameter, -900, y + index * 100, collection=collection, parameter_name=name)
        three = node(made, unreal.MaterialExpressionComponentMask, -700, y + index * 100, r=True, g=True, b=True, a=False)
        join(one, "", three, "")
        drawn[name] = (three, "")
    return drawn


def material(name):
    path = f"{HOME}/{name}"
    if unreal.EditorAssetLibrary.does_asset_exist(path):
        made = unreal.load_asset(path)
        EDIT.delete_all_material_expressions(made)
    else:
        made = unreal.AssetToolsHelpers.get_asset_tools().create_asset(name, HOME, unreal.Material, unreal.MaterialFactoryNew())
    if not made:
        raise RuntimeError(f"{name} could not be made")
    return made


def near(made, kind, y):
    """A place in the world as plain numbers. Exact near the origin, and good enough from space."""
    one, short = node(made, kind, -1100, y), node(made, unreal.MaterialExpressionTruncateLWC, -900, y)
    join(one, "", short, "")
    return short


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
    # The same picture once more, for code that looks at it at another sharpness.
    whole = node(made, unreal.MaterialExpressionTextureObjectParameter, -800, y + 250, parameter_name=f"{overlay}_Texture",
                 texture=unreal.load_asset("/Engine/EngineResources/Black"), sampler_type=unreal.MaterialSamplerType.SAMPLERTYPE_COLOR)
    return drawn, whole, place


def rock(made):
    return {name: (node(made, unreal.MaterialExpressionTextureObject, -900, 2600 + 200 * index, texture=unreal.load_asset(f"{HOME}/T_Rock{name}"),
                        sampler_type=unreal.MaterialSamplerType.SAMPLERTYPE_LINEAR_COLOR), "") for index, name in enumerate(("Beds", "Massive"))}


def ground(collection, clouds):
    made = material(NAME)
    made.set_editor_property("tangent_space_normal", False)
    made.set_editor_property("blend_mode", unreal.BlendMode.BLEND_MASKED)

    corners = [node(made, unreal.MaterialExpressionTextureCoordinate, -1500, -400 + index * 100, coordinate_index=index) for index in range(3)]
    photo, whole, where = picture(made, 0, "Overlay0", corners)
    short = near(made, unreal.MaterialExpressionWorldPosition, 300)
    seen = near(made, unreal.MaterialExpressionCameraPositionWS, 600)
    up = node(made, unreal.MaterialExpressionVertexNormalWS, -900, 400)
    time = node(made, unreal.MaterialExpressionTime, -900, 500)
    three, one = unreal.CustomMaterialOutputType.CMOT_FLOAT3, unreal.CustomMaterialOutputType.CMOT_FLOAT1
    drawn = custom(made, 200, GROUND, three, {"Photo": (photo, "RGB"), "Alpha": (photo, "A"), "Whole": (whole, ""), "PhotoUV": (where, ""), **rock(made), "Place": (short, ""), "Eye": (seen, ""), "Upward": (up, ""), "RockReach": (node(made, unreal.MaterialExpressionCollectionParameter, -900, 600, collection=collection, parameter_name="RockReach"), ""), "Seconds": (time, "")},
                   Normal=three, Roughness=one, Shine=one)
    # The first output of a custom node has no name of its own in some versions.
    first = "return" if EDIT.connect_material_property(drawn, "return", P.MP_BASE_COLOR) else ""
    veiled = custom(made, 900, CLOUDS, three, {"Colour": (drawn, first), "Facing": (drawn, "Normal"), "Rough": (drawn, "Roughness"), "Gloss": (drawn, "Shine"),
                                               "Place": (short, ""), "Eye": (seen, ""), "Map": (clouds(made), ""), **axes(made, collection, 1100)},
                    Normal=three, Roughness=one, Shine=one)
    fill(veiled, first, P.MP_BASE_COLOR)
    fill(veiled, "Normal", P.MP_NORMAL)
    fill(veiled, "Roughness", P.MP_ROUGHNESS)
    fill(veiled, "Shine", P.MP_SPECULAR)
    def number(name, y):
        return node(made, unreal.MaterialExpressionCollectionParameter, -900, y, collection=collection, parameter_name=name), ""
    corner = {f"{side}{index}": number(f"Hole{side}{index}", 2000 + 100 * index + (1700 if side == "B" else 0)) for side in "AB" for index in range(HOLES)}
    left = custom(made, 700, HOLE, one, {"Place": (short, ""), "Count": number("HoleCount", 1800), "All": number("HoleAll", 1900), **corner})
    fill(left, "", P.MP_OPACITY_MASK)
    zoomies_runner.compile_material(made)
    unreal.EditorAssetLibrary.save_loaded_asset(made)


def stars(collection, sky):
    made = material("M_Stars")
    made.set_editor_property("blend_mode", unreal.BlendMode.BLEND_ADDITIVE)
    made.set_editor_property("shading_model", unreal.MaterialShadingModel.MSM_UNLIT)
    made.set_editor_property("two_sided", True)
    drawn = custom(made, 200, STARS, unreal.CustomMaterialOutputType.CMOT_FLOAT3,
                   {"Place": (near(made, unreal.MaterialExpressionWorldPosition, 0), ""), "Eye": (near(made, unreal.MaterialExpressionCameraPositionWS, 100), ""),
                    "Map": (sky(made), ""), **axes(made, collection, 300)})
    fill(drawn, "", P.MP_EMISSIVE_COLOR)
    zoomies_runner.compile_material(made)
    unreal.EditorAssetLibrary.save_loaded_asset(made)


def shooting_star():
    made = material("M_ShootingStar")
    made.set_editor_property("blend_mode", unreal.BlendMode.BLEND_ADDITIVE)
    made.set_editor_property("shading_model", unreal.MaterialShadingModel.MSM_UNLIT)
    made.set_editor_property("two_sided", True)
    told = {name: (node(made, unreal.MaterialExpressionScalarParameter, -900, 300 + 100 * index, parameter_name=name, default_value=0.0, use_custom_primitive_data=True, primitive_data_index=index), "")
            for index, name in enumerate(("Shown", "Burst", "Shape"))}
    drawn = custom(made, 200, SHOOTING_STAR, unreal.CustomMaterialOutputType.CMOT_FLOAT3, {"UV": (node(made, unreal.MaterialExpressionTextureCoordinate, -900, 200), ""), **told})
    fill(drawn, "", P.MP_EMISSIVE_COLOR)
    zoomies_runner.compile_material(made)
    unreal.EditorAssetLibrary.save_loaded_asset(made)


def run():
    squeeze, kinds = unreal.TextureCompressionSettings, unreal.MaterialSamplerType
    clouds, sky = texture("T_CloudsFromSpace", "jpg", squeeze.TC_ALPHA), texture("T_Stars", "png", squeeze.TC_GRAYSCALE)
    for name in ("T_RockBeds", "T_RockMassive"):
        texture(name, "jpg", squeeze.TC_BC7)
    collection = space()

    def map_of(which, kind):
        return lambda made: node(made, unreal.MaterialExpressionTextureObject, -900, 1600, texture=which, sampler_type=kind)
    ground(collection, map_of(clouds, kinds.SAMPLERTYPE_ALPHA))
    stars(collection, map_of(sky, kinds.SAMPLERTYPE_LINEAR_GRAYSCALE))
    shooting_star()
