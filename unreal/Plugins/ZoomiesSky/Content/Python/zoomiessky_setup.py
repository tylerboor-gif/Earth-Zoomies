"""Makes the clouds: their two pictures and the material that cuts heaps out of them and lights them. Run by ZoomiesCore, see zoomies_runner.py."""
from pathlib import Path

import unreal
import zoomies_runner

VERSION = 5
HOME = "/ZoomiesSky/Clouds"
ART = Path(__file__).resolve().parents[2] / "Art"
EDIT = unreal.MaterialEditingLibrary
P = unreal.MaterialProperty
ONE, TWO, THREE, FOUR = (getattr(unreal.CustomMaterialOutputType, f"CMOT_FLOAT{n}") for n in (1, 2, 3, 4))

# Metres. Every one goes a whole number of times into the first, so that moving the world by it changes nothing.
SIZES = """
const float Weather = 208000.0f, Heap = 26000.0f, Billow = 2600.0f, Fine = 650.0f;
"""
# How far inside a heap a point lies, before its billows: a flat floor and a round top. Up: 0 at the floor of the layer, 1 at its top.
BODY = """
    float2 Spot = At.xy;
    float3 Broad = Texture2DSampleLevel(Heaps, HeapsSampler, Spot / Heap, 0.8f).rgb;
    float Much = Share * lerp(0.35f, 1.65f, Texture2DSampleLevel(Heaps, HeapsSampler, Spot / Weather + 0.37f, 0.0f).g);
    float Inside = (Broad.r - 1.0f + Much) / max(Much, 0.05f);
    float Top = (0.3f + 0.7f * Broad.g) * sqrt(saturate(Inside * 1.5f)) + 0.001f;
    float Round = Up / Top;
    float Body = saturate(Inside * 2.6f) * saturate(1.0f - Round * Round) * smoothstep(0.0f, 0.06f, Up);
"""
# Read first and cheaply. Where it says nothing, Unreal goes on to the next step without the rest.
CUT = SIZES + """
float2 Moved = Place.xy * 0.01f + Shift.xy;
float3 At = float3(Moved, 0.0f);
float Up = MaterialExpressionCloudSampleNormAltitudeInLayer(Parameters);
if (Up <= 0.0f || Up >= 1.0f || Presence <= 0.0f) return float4(0.0f, 0.0f, 0.0f, 0.0f);
""" + BODY + """
return float4(Body, Inside, Broad.g, Much);
"""
# The light is worked out here and handed over as a glow, which costs a third of what Unreal's own way does: that one
# would trace a big shadow map for the clouds alone. Units: metres, lux, and candelas a square metre.
LIGHT = SIZES + """
Glow = float3(0.0f, 0.0f, 0.0f);
float3 From = float3(Place.xy * 0.01f + Shift.xy, MaterialExpressionCloudSampleAltitudeInLayer(Parameters) * 0.01f);
float Range = length(Parameters.WorldPosition_CamRelative) * 0.01f;
float There = Presence * (1.0f - smoothstep(Far * 0.55f, Far, Range));
float Mip = log2(max(Range * 0.004f / (Billow / 128.0f), 1.0f));
float3 Sunward = ResolvedView.AtmosphereLightDirection[0].xyz;
float Dense = 0.0f, Shade = 0.0f, Gone = 0.0f, Stride = 70.0f;
#if SHADER_SHADOW_PS
const int Looks = 0;
#else
const int Looks = (int)Taps;
#endif
[loop]
for (int Look = 0; Look <= Looks; Look++)
{
    float3 At = From + Sunward * Gone;
    float Up = At.z / Deep;
    if (Up >= 1.0f) break;
    """ + BODY + """
    float Here = 0.0f;
    if (Body > 0.0f)
    {
        float3 Drift = float3(At.xy, At.z * 1.15f - Shift.z);
        float Bubble = Texture3DSampleLevel(Billows, BillowsSampler, Drift / Billow, Mip + (Look > 0 ? 1.0f : 0.0f)).r;
        float Small = Look > 0 ? 0.5f : Texture3DSampleLevel(Billows, BillowsSampler, Drift.yxz / Fine, log2(max(Range * 0.004f / (Fine / 128.0f), 1.0f))).g;
        float Eaten = (1.0f - Bubble) * (1.0f - Frill) + (1.0f - Small) * Frill;
        Here = saturate((Body - Eaten * Bite) * Edge);
    }
    if (Look == 0)
    {
        Dense = Here;
        if (Dense <= 0.0f) return 0.0f;
        Gone = Stride * 0.5f;
    }
    else
    {
        Shade += Here * Thick * Murk * Stride;
        Gone += Stride * 1.4f;
        Stride *= 1.9f;
    }
}
// Close by, one step can be a whole wall. Thinner there, he flies through mist instead of grain.
float Thickness = Dense * Thick * There * lerp(0.2f, 1.0f, smoothstep(100.0f, 3000.0f, Range));
#if !SHADER_SHADOW_PS
float Toward = dot(-Parameters.CameraVector, Sunward);
float Ahead = 0.0796f * (1.0f - 0.7f * 0.7f) / pow(max(1.0f + 0.7f * 0.7f - 2.0f * 0.7f * Toward, 0.001f), 1.5f);
float Behind = 0.0796f * (1.0f - 0.2f * 0.2f) / pow(max(1.0f + 0.2f * 0.2f + 2.0f * 0.2f * Toward, 0.001f), 1.5f);
float Rise = saturate(From.z / Deep);
// Light that has gone round inside comes out softer, and still where hardly any gets straight through.
float Straight = lerp(Behind, Ahead, 0.42f) * exp(-Shade);
float Round1 = 0.11f * exp(-Shade * 0.35f), Round2 = 0.03f * exp(-Shade * 0.08f);
float3 Sun = ResolvedView.AtmosphereLightIlluminanceOnGroundPostTransmittance[0].rgb * SunTint;
float3 Sky = SkyGlow * lerp(0.5f, 1.0f, Rise) * SkyShare;
float3 Below = GroundGlow * (1.0f - Rise) * 0.5f;
Glow = Thickness * (Sun * (Straight + Round1 + Round2) * Bright + Sky + Below);
#endif
return Thickness;
"""


def texture(name, squeeze):
    path = f"{HOME}/{name}"
    task = unreal.AssetImportTask()
    for key, value in (("filename", str(ART / f"{name}.png")), ("destination_path", HOME), ("destination_name", name),
                       ("automated", True), ("replace_existing", True), ("save", False)):
        task.set_editor_property(key, value)
    unreal.AssetToolsHelpers.get_asset_tools().import_asset_tasks([task])
    found = unreal.load_asset(path)
    if not found:
        raise RuntimeError(f"{name}.png could not be imported")
    found.set_editor_property("srgb", False)
    found.set_editor_property("compression_settings", squeeze)
    unreal.EditorAssetLibrary.save_loaded_asset(found)
    return found


def cube(name, sheet, edge):
    """The slices on a sheet, put on top of each other."""
    path = f"{HOME}/{name}"
    made = unreal.load_asset(path) if unreal.EditorAssetLibrary.does_asset_exist(path) else \
        unreal.AssetToolsHelpers.get_asset_tools().create_asset(name, HOME, unreal.VolumeTexture, unreal.VolumeTextureFactory())
    if not made:
        raise RuntimeError(f"{name} could not be made")
    made.set_editor_property("source2d_tile_size_x", edge)
    made.set_editor_property("source2d_tile_size_y", edge)
    made.set_editor_property("source2d_texture", sheet)
    made.set_editor_property("srgb", False)
    made.set_editor_property("mip_gen_settings", unreal.TextureMipGenSettings.TMGS_SIMPLE_AVERAGE)
    made.set_editor_property("compression_settings", unreal.TextureCompressionSettings.TC_MASKS)
    unreal.EditorAssetLibrary.save_loaded_asset(made)
    return made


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
        raise RuntimeError(f"{out or 'the result'} could not be connected")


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


def run():
    squeeze = unreal.TextureCompressionSettings
    heaps = texture("T_Sky_Heaps", squeeze.TC_VECTOR_DISPLACEMENTMAP)  # squeezed, its blocks would show as pleats in the clouds
    billows = cube("VT_Sky_Billows", texture("T_Sky_Billows", squeeze.TC_VECTOR_DISPLACEMENTMAP), 128)

    name = "M_Clouds"
    path = f"{HOME}/{name}"
    if unreal.EditorAssetLibrary.does_asset_exist(path):
        made = unreal.load_asset(path)
        EDIT.delete_all_material_expressions(made)
    else:
        made = unreal.AssetToolsHelpers.get_asset_tools().create_asset(name, HOME, unreal.Material, unreal.MaterialFactoryNew())
    if not made:
        raise RuntimeError(f"{name} could not be made")
    # In this order: Unreal compiles after each line, and refuses a volume that is not additive.
    made.set_editor_property("blend_mode", unreal.BlendMode.BLEND_ADDITIVE)
    made.set_editor_property("material_domain", unreal.MaterialDomain.MD_VOLUME)
    made.set_editor_property("used_with_volumetric_cloud", True)

    place = node(made, unreal.MaterialExpressionWorldPosition, -1300, 0)
    short = node(made, unreal.MaterialExpressionTruncateLWC, -1100, 0)
    join(place, "", short, "")
    flat = node(made, unreal.MaterialExpressionTextureObjectParameter, -1100, 100, parameter_name="Heaps", texture=heaps,
                sampler_type=unreal.MaterialSamplerType.SAMPLERTYPE_LINEAR_COLOR)
    solid = node(made, unreal.MaterialExpressionTextureObjectParameter, -1100, 200, parameter_name="Billows", texture=billows,
                 sampler_type=unreal.MaterialSamplerType.SAMPLERTYPE_MASKS)
    spot = 300

    def number(name, value):
        nonlocal spot
        spot += 70
        return node(made, unreal.MaterialExpressionScalarParameter, -1100, spot, parameter_name=name, default_value=value), ""

    def colour(name, *value):
        nonlocal spot
        spot += 130
        return node(made, unreal.MaterialExpressionVectorParameter, -1100, spot, parameter_name=name, default_value=unreal.LinearColor(*value)), ""

    shift, share, presence = colour("Shift", 0.0, 0.0, 0.0, 0.0), number("Share", 0.4), number("Presence", 1.0)
    cut = custom(made, 0, CUT, FOUR, {"Place": (short, ""), "Heaps": (flat, ""), "Shift": shift, "Share": share, "Presence": presence})
    # Unreal only lends its function for this to a material that holds the node.
    above = node(made, unreal.MaterialExpressionSkyAtmosphereDistantLightScatteredLuminance, -1100, 260)
    light = custom(made, 400, LIGHT, ONE, {
        "SkyGlow": (above, ""),
        "Place": (short, ""), "Heaps": (flat, ""), "Billows": (solid, ""), "Shift": shift, "Share": share, "Presence": presence,
        "Deep": number("Deep", 900.0), "Far": number("Far", 45000.0), "Taps": number("Taps", 3.0), "Bite": number("Bite", 0.8),
        "Edge": number("Edge", 4.0), "Thick": number("Thick", 0.022), "Bright": number("Bright", 1.0), "Frill": number("Frill", 0.28), "Murk": number("Murk", 2.0), "SkyShare": number("SkyShare", 1.0),
        "SunTint": colour("SunTint", 1.0, 1.03, 1.10, 1.0), "GroundGlow": colour("GroundGlow", 3000.0, 2700.0, 2200.0, 1.0)}, Glow=THREE)
    if not EDIT.connect_material_property(light, "return", P.MP_SUBSURFACE_COLOR):
        fill(light, "", P.MP_SUBSURFACE_COLOR)
    fill(light, "Glow", P.MP_EMISSIVE_COLOR)
    black = node(made, unreal.MaterialExpressionConstant3Vector, -400, 800, constant=unreal.LinearColor(0.0, 0.0, 0.0, 1.0))
    fill(black, "", P.MP_BASE_COLOR)
    more = node(made, unreal.MaterialExpressionVolumetricAdvancedMaterialOutput, 0, 900)
    more.set_editor_property("gray_scale_material", False)
    more.set_editor_property("ray_march_volume_shadow", False)
    join(cut, "", more, "ConservativeDensity")
    zoomies_runner.compile_material(made)
    unreal.EditorAssetLibrary.save_loaded_asset(made)
