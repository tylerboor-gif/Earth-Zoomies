"""Makes the materials of the water he stirs up. Run by ZoomiesCore, see zoomies_runner.py.

The shapes come from Source/ZoomiesFlight/Core/WaterFx.cpp, and the look from the browser game's src/flyer/water.js.
Tests/water_look.mjs draws the same code in a browser, to look at it without Unreal.
"""
VERSION = 1
HOME = "/ZoomiesFlight/Materials"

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

    def make(name, code, pins, lighting, lift=None, lifted=("More",)):
        path = f"{HOME}/{name}"
        if unreal.EditorAssetLibrary.does_asset_exist(path):
            made = unreal.load_asset(path)
            edit.delete_all_material_expressions(made)
        else:
            made = unreal.AssetToolsHelpers.get_asset_tools().create_asset(name, HOME, unreal.Material, unreal.MaterialFactoryNew())
        if not made:
            raise RuntimeError(f"{name} could not be made")
        made.set_editor_property("blend_mode", unreal.BlendMode.BLEND_TRANSLUCENT)
        made.set_editor_property("translucency_lighting_mode", lighting)
        made.set_editor_property("two_sided", True)

        def node(kind, x, y, **values):
            one = edit.create_material_expression(made, kind, x, y)
            for key, value in values.items():
                one.set_editor_property(key, value)
            return one

        def number(pin, y):
            return node(unreal.MaterialExpressionScalarParameter, -1000, y, parameter_name=pin, default_value=0.0)

        sources = {}
        for index, pin in enumerate(pins):
            y = index * 150
            if pin in ("Spot", "More", "Rest"):
                sources[pin] = node(unreal.MaterialExpressionTextureCoordinate, -1000, y, coordinate_index=("Spot", "More", "Rest").index(pin))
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

        drawn = custom(code, 0, kinds.CMOT_FLOAT3, pins,
                       (("Opacity", kinds.CMOT_FLOAT1), ("Normal", kinds.CMOT_FLOAT3), ("Roughness", kinds.CMOT_FLOAT1)))
        for name_, into in (("return", props.MP_BASE_COLOR), ("Opacity", props.MP_OPACITY), ("Normal", props.MP_NORMAL), ("Roughness", props.MP_ROUGHNESS)):
            out(drawn, name_, into)
        if lift is not None:
            # Up by the waves, and a little towards the camera, so that the lumps of Google's sea don't show through. Centimetres.
            up = node(unreal.MaterialExpressionVertexNormalWS, -400, 900)
            eye = node(unreal.MaterialExpressionCameraVectorWS, -400, 1000)
            high = custom(lift, 700, kinds.CMOT_FLOAT1, lifted)
            names = []
            for pin in ("High", "Up", "Eye"):
                one = unreal.CustomInput()
                one.set_editor_property("input_name", pin)
                names.append(one)
            offset = node(unreal.MaterialExpressionCustom, -150, 800, code="return Up * (High * 100.0f) + Eye * 8.0f;", output_type=kinds.CMOT_FLOAT3, inputs=names)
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
