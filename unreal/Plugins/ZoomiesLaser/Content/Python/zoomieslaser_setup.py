"""Makes the laser's materials and imports its sounds. Run by ZoomiesCore; see zoomies_runner.py."""
from pathlib import Path

import unreal
import zoomies_runner

VERSION = 12
MATERIALS = "/ZoomiesLaser/Materials"
SOUNDS = "/ZoomiesLaser/Sounds"
EFFECTS = "/ZoomiesLaser/Effects"
WRECKS = "/ZoomiesLaser/Wreck"
LOOPS = {"Hum", "Sizzle"}

lib = unreal.MaterialEditingLibrary
MP = unreal.MaterialProperty


# One picture out of a sheet of 8 by 8 (see Tools/smoke.cpp), blended with the one after it. The last runs over into the first.
FRAME = """float First = floor(Frame);
float4 Got = 0;
for (int I = 0; I < 2; I++)
{
	float Which = fmod(First + I, 64.0f);
	float2 At = (float2(fmod(Which, 8.0f), floor(Which / 8.0f)) + clamp(UV, 0.004f, 0.996f)) / 8.0f;
	Got += Texture2DSample(Sheet, SheetSampler, At) * (I == 0 ? 1.0f - (Frame - First) : Frame - First);
}
"""

# Smoke, dust and steam: one material, so that they can be sorted together.
PUFF = FRAME + """Opacity = saturate(Got.a * Strength);
float2 Bulge = float2(Got.r * 2.0f - 1.0f, 1.0f - Got.g * 2.0f);
Normal = normalize(float3(Bulge * 1.4f, 0.45f));
float3 Tint = Shade * lerp(float3(1.0f, 1.0f, 1.0f), float3(1.0f, 0.86f, 0.7f), Warm);
return Tint * lerp(0.4f, 1.15f, saturate(Got.b * 1.5f));"""

# What burns: dull red, orange, yellow, nearly white.
HEAT = """float3 Light = float3(pow(saturate(Hot * 2.2f), 1.5f) * 3.2f, pow(saturate(Hot * 1.5f - 0.08f), 2.0f) * 2.0f, pow(saturate(Hot * 1.4f - 0.6f), 2.0f) * 1.3f);
"""
FIRE = FRAME + """float Hot = Got.r * Got.r;
""" + HEAT + """Opacity = saturate(Got.a * Strength);
Soot = 0.05f * (0.35f + Got.g);
return Light * Bright;"""

# All that shows when a building breaks: splintered wood, plaster, brick, and the crushed stuff between. Kind is what Debris.h calls Stuff.
# Spots: where the beam has just cut, in the building, and how far each reaches; Heat has one number for each. Chars: where fire has been.
WRECK = """float What = floor(Kind * 4.0f + 0.5f);
float2 At2 = What > 0.5f && What < 1.5f ? UV / 1.87f : UV / 2.0f;
float2 X = ddx(At2), Y = ddy(At2);
float3 Scan, Shape;
Base = pow(max(Tint, 0.0f), 2.2f);
if (What < 0.5f)
{
	Scan = Texture2DSampleGrad(Rubble, RubbleSampler, At2, X, Y).rgb;
	Shape = Texture2DSampleGrad(RubbleForm, RubbleFormSampler, At2, X, Y).rgb;
	// Laid over itself at another size, so that it does not repeat.
	Scan *= 0.55f + 0.9f * Texture2DSampleGrad(Rubble, RubbleSampler, At2.yx * 0.27f, X.yx * 0.27f, Y.yx * 0.27f).g * 1.6f;
	Base *= Scan * 1.1f;
}
else if (What < 1.5f)
{
	Scan = Texture2DSampleGrad(Wood, WoodSampler, At2, X, Y).rgb;
	Shape = Texture2DSampleGrad(WoodForm, WoodFormSampler, At2, X, Y).rgb;
	Base *= lerp(dot(Scan, float3(0.3f, 0.6f, 0.1f)), Scan, 0.5f);
}
else
{
	Scan = Texture2DSampleGrad(Stone, StoneSampler, At2, X, Y).rgb;
	Shape = Texture2DSampleGrad(StoneForm, StoneFormSampler, At2, X, Y).rgb;
	Base *= What < 2.5f ? 0.72f + 0.55f * Scan.r : What < 3.5f ? 0.45f + 1.5f * Scan.g : 1.0f;
	Shape.xy = lerp(0.5f, Shape.xy, What < 2.5f ? 0.3f : 0.9f);
}
float2 Lean = Shape.xy * 2.0f - 1.0f;
Normal = normalize(float3(Lean * 1.2f, sqrt(saturate(1.0f - dot(Lean, Lean))) + 0.02f));
// Dust lies on whatever looks up.
float Dust = saturate(Up * 1.4f - 0.35f) * saturate(0.15f + Patch * 0.8f) * (What < 0.5f ? 0.3f : 0.6f);
Base = lerp(Base, float3(0.36f, 0.33f, 0.29f) * (0.65f + 0.6f * Shape.z), Dust);
Roughness = lerp(0.88f, 0.97f, Dust);
Occlusion = 0.45f + 0.55f * saturate(Shape.z * 1.6f);
float4 Chars[4] = { CharA, CharB, CharC, CharD };
float Burnt = 0, Middle = 0;
for (int J = 0; J < 4; J++)
{
	float Near = 1.0f - distance(At, Chars[J].xyz) / max(Chars[J].w, 1.0f);
	if (Chars[J].w > 1.0f)
	{
		Burnt = max(Burnt, saturate(Near * 2.2f + (Patch - 0.35f) * 1.1f + (Shape.z - 0.5f) * 0.5f));
		Middle = max(Middle, saturate(Near * 1.8f - 0.3f));
	}
}
float4 Spots[4] = { SpotA, SpotB, SpotC, SpotD };
float Hot = 0;
for (int I = 0; I < 4; I++)
{
	float Reach = distance(At, Spots[I].xyz) / max(Spots[I].w, 1.0f);
	Hot = max(Hot, Heat[I] * saturate(1.0f - abs(Reach - 0.95f) * 2.2f));
	// The beam chars the edge of the cut, here more, there less. What is behind it keeps its colours, or a hole is a black patch.
	Burnt = max(Burnt, Spots[I].w > 1.0f ? saturate(1.15f - abs(Reach - 1.05f) * 2.4f + (Patch - 0.5f) * 1.6f) * 0.9f : 0.0f);
}
Base = lerp(Base, 0.014f + 0.022f * Shape.z, Burnt * 0.92f);
// Narrow veins of it, in the splinters and cracks, not a coat of paint.
Hot *= saturate((1.0f - Shape.z) * 1.5f - 0.25f) * saturate(Patch * 2.4f - 0.7f) * 0.8f;
// Coals in the cracks, breathing.
float Breath = 0.6f + 0.4f * sin(Now * 1.9f + Patch * 23.0f + At.x * 0.02f);
Hot = max(Hot, Middle * Burnt * saturate(1.0f - Shape.z * 1.9f) * Breath * 0.62f);
""" + HEAT + "return Light * 2.0f;"

# Lumps that fly about: a corner of the rubble scan, another for each.
LUMP = """float2 At = UV * 0.22f + float2(Own, frac(Own * 7.31f));
return Texture2DSample(Rubble, RubbleSampler, At).rgb * (0.7f + 0.9f * frac(Own * 13.7f));"""

# Burnt ground, thrown outward in rays.
SCORCH = """float2 Off = UV * 2.0f - 1.0f;
float Turn = atan2(Off.y, Off.x), Far = length(Off);
float Rays = sin(Turn * 7.0f + Patch * 4.0f) * 0.5f + sin(Turn * 17.0f - Patch * 6.0f) * 0.5f;
float Deep = (1.0f - Far) * 2.1f + (Patch - 0.5f) * 1.3f + Rays * 0.22f * saturate(Far * 1.6f);
Opacity = saturate(Deep) * saturate((1.0f - Far) * 6.0f) * 0.95f;
float3 Scan = Texture2DSample(Burnt, BurntSampler, UV * 1.7f).rgb;
return Scan * lerp(0.5f, 0.09f, saturate(Deep * 0.8f));"""

# What the cloud of a fallen house leaves on lawns, streets and cars.
SETTLED = """float2 Off = abs(UV * 2.0f - 1.0f);
float Far = length(max(Off - 0.45f, 0.0f)) / 0.55f;
Opacity = saturate((1.0f - Far) * 1.5f + (Patch - 0.6f) * 1.2f) * saturate((1.0f - Far) * 4.0f) * 0.62f * (0.55f + 0.45f * Fine) * Fade;
return float3(0.40f, 0.37f, 0.32f) * (0.8f + 0.35f * Fine);"""


class Graph:
    """A material being written. Each method adds a node and returns it."""

    def __init__(self, name, **settings):
        path = f"{MATERIALS}/{name}"
        # An existing one is emptied and written again, so whatever uses it stays joined to it.
        self.material = unreal.load_asset(path) if unreal.EditorAssetLibrary.does_asset_exist(path) else None
        if self.material is None:
            self.material = unreal.AssetToolsHelpers.get_asset_tools().create_asset(
                name, MATERIALS, unreal.Material, unreal.MaterialFactoryNew())
        if self.material is None:
            raise RuntimeError(f"could not make {path}")
        lib.delete_all_material_expressions(self.material)
        for key, value in settings.items():
            self.material.set_editor_property(key, value)
        self.path = path
        self.count = 0

    def node(self, kind, pins=None, **settings):
        self.count += 1
        made = lib.create_material_expression(self.material, getattr(unreal, "MaterialExpression" + kind),
                                              -200 * (self.count % 7) - 200, 140 * (self.count // 7))
        for key, value in settings.items():
            made.set_editor_property(key, value)
        for pin, source in (pins or {}).items():
            source, output = source if isinstance(source, tuple) else (source, "")
            if not lib.connect_material_expressions(source, output, made, pin):
                raise RuntimeError(f"{self.path}: {kind} has no pin {pin!r}")
        return made

    def number(self, value):
        return self.node("Constant", r=value)

    def color(self, r, g, b):
        return self.node("Constant3Vector", constant=unreal.LinearColor(r, g, b, 1))

    def times(self, a, b):
        return self.node("Multiply", {"A": a, "B": b if not isinstance(b, (int, float)) else self.number(b)})

    def power(self, a, exponent):
        return self.node("Power", {"Base": a, "Exp": self.number(exponent)})

    def mix(self, a, b, alpha):
        return self.node("LinearInterpolate", {"A": a, "B": b, "Alpha": alpha})

    def facing(self):
        """1 where the surface faces the camera, 0 at its rim."""
        dot = self.node("DotProduct", {"A": self.node("PixelNormalWS"), "B": self.node("CameraVectorWS")})
        return self.node("Saturate", {"": dot})

    def glow(self, light):
        """Light as bright on the screen by day as by night: 1 is about white. Plain numbers are nothing next to a real sun."""
        return self.times(light, self.node("EyeAdaptationInverse"))

    def noise(self, scale, low=0.0, high=1.0, stuck=False):
        """Stuck to the thing it is on, or standing still in the world, through which things then move."""
        return self.node("Noise", {"": self.node("LocalPosition")} if stuck else None, scale=scale, levels=2, output_min=low, output_max=high, quality=1)

    def disc(self):
        """1 in the middle of a decal, 0 at its edge."""
        middle = self.node("Constant2Vector", r=0.5, g=0.5)
        far = self.node("Distance", {"A": self.node("TextureCoordinate"), "B": middle})
        return self.node("Saturate", {"": self.node("OneMinus", {"": self.times(far, 2.0)})})

    def code(self, text, gives, more=None, **inputs):
        """A piece of shader code. gives: how many numbers it returns; more: names and sizes of what else it gives."""
        sizes = {n: getattr(unreal.CustomMaterialOutputType, f"CMOT_FLOAT{n}") for n in (1, 2, 3, 4)}
        names = []
        for name in inputs:
            pin = unreal.CustomInput()
            pin.set_editor_property("input_name", name)
            names.append(pin)
        others = []
        for name, size in (more or {}).items():
            other = unreal.CustomOutput()
            other.set_editor_property("output_name", name)
            other.set_editor_property("output_type", sizes[size])
            others.append(other)
        return self.node("Custom", inputs, code=text, output_type=sizes[gives], inputs=names, additional_outputs=others)

    def each(self, index, usual):
        """A number that every copy of a mesh has for itself."""
        return self.node("PerInstanceCustomData", data_index=index, const_default_value=usual)

    def out(self, prop, source, output=""):
        if not lib.connect_material_property(source, output, prop):
            raise RuntimeError(f"{self.path}: could not connect {prop}")

    def done(self):
        zoomies_runner.compile_material(self.material)
        if not unreal.EditorAssetLibrary.save_asset(self.path, only_if_is_dirty=False):
            raise RuntimeError(f"could not save {self.path}")


# A beam looks equally thin near and far: each end of the tube is as wide as its distance from the eye asks for.
# Its length comes this way too: a mesh stretched to half a kilometre and a hair wide is too much for the way Unreal packs a scale.
WIDE = """float3 Along = normalize(Axis);
float Move = (At.z + 50.0f) * 0.01f * (Long - 100.0f);
float3 Side = Turned - Along * dot(Turned, Along);
float Away = length(Seen + Along * Move);
return Along * Move + Side * (Glow * (Near + Away * Far) * 0.02f - 1.0f);"""

# Bright along its middle, seen from any side, even along it. The caps at its ends are left out.
SOFT = """float3 Along = normalize(Axis);
float3 Seen = View - Along * dot(View, Along);
float Side = saturate(dot(normalize(Out - Along * dot(Out, Along) + 0.00001f), normalize(Seen + 0.00001f)));
return pow(Side, 4.0f) * (abs(dot(Out, Along)) < 0.7f ? 1.0f : 0.0f);"""


def beam(name, rgb, strength, blend, near, far):
    g = Graph(name, shading_model=unreal.MaterialShadingModel.MSM_UNLIT, blend_mode=blend)
    glow = g.node("ScalarParameter", parameter_name="Glow", default_value=0.0, use_custom_primitive_data=True, primitive_data_index=0)
    long = g.node("ScalarParameter", parameter_name="Long", default_value=100.0, use_custom_primitive_data=True, primitive_data_index=1)
    turned = dict(transform_source_type=unreal.MaterialVectorCoordTransformSource.TRANSFORMSOURCE_LOCAL, transform_type=unreal.MaterialVectorCoordTransform.TRANSFORM_WORLD)
    at, out = g.node("LocalPosition"), g.node("VertexNormalWS")
    axis = g.node("Transform", {"": g.color(0, 0, 1)}, **turned)
    seen = g.node("Subtract", {"A": g.node("WorldPosition"), "B": g.node("CameraPositionWS")})
    g.out(MP.MP_WORLD_POSITION_OFFSET, g.code(WIDE, 3, At=at, Turned=g.node("Transform", {"": at}, **turned), Axis=axis, Seen=seen, Glow=glow, Long=long,
                                              Near=g.number(near), Far=g.number(far)))
    if blend == unreal.BlendMode.BLEND_ADDITIVE:
        g.out(MP.MP_OPACITY, g.code(SOFT, 1, Out=out, Axis=axis, View=g.node("CameraVectorWS")))
    g.out(MP.MP_EMISSIVE_COLOR, g.glow(g.times(g.color(*rgb), strength)))
    g.done()


# A small hot point with uneven rays that flicker, not a ball.
GLARE = """float2 Off = Out.xy;
float Far = length(Off), Turn = atan2(Off.y, Off.x), Beat = floor(Now * 24.0f);
float Ray = sin(Turn * 3.0f + Beat * 1.7f) * 0.5f + sin(Turn * 7.0f - Beat * 2.9f) * 0.3f + sin(Turn * 13.0f + Beat * 4.1f) * 0.2f;
float Edge = 0.62f + 0.38f * Ray;
return pow(saturate(1.0f - Far / Edge), 2.5f) + exp(-Far * Far * 60.0f);"""


def glare(name, rgb, strength):
    g = Graph(name, shading_model=unreal.MaterialShadingModel.MSM_UNLIT, blend_mode=unreal.BlendMode.BLEND_ADDITIVE)
    seen = g.node("Transform", {"": g.node("PixelNormalWS")}, transform_source_type=unreal.MaterialVectorCoordTransformSource.TRANSFORMSOURCE_WORLD,
                  transform_type=unreal.MaterialVectorCoordTransform.TRANSFORM_VIEW)
    g.out(MP.MP_OPACITY, g.code(GLARE, 1, Out=seen, Now=g.node("Time")))
    g.out(MP.MP_EMISSIVE_COLOR, g.glow(g.times(g.color(*rgb), strength)))
    g.done()


def glowing(name, rgb, strength, blend, sharp=None, opacity=1.0, instanced=False):
    settings = dict(shading_model=unreal.MaterialShadingModel.MSM_UNLIT, blend_mode=blend)
    if instanced:
        settings["used_with_instanced_static_meshes"] = True
    g = Graph(name, **settings)
    light = g.times(g.color(*rgb), strength)
    if sharp is not None:
        soft = g.power(g.facing(), sharp)
        # Adding light already multiplies it by the opacity.
        g.out(MP.MP_OPACITY, g.times(soft, opacity))
    g.out(MP.MP_EMISSIVE_COLOR, g.glow(light))
    g.done()


def cloud(name, sheet, burns):
    """A flat picture that the game turns to the camera. Soft where it meets a wall, gone right before the eye."""
    g = Graph(name, blend_mode=unreal.BlendMode.BLEND_TRANSLUCENT, used_with_instanced_static_meshes=True, two_sided=True,
              translucency_lighting_mode=unreal.TranslucencyLightingMode.TLM_VOLUMETRIC_DIRECTIONAL)
    # In the order in which AZoomiesEffects::DrawMotes writes them.
    given = dict(UV=g.node("TextureCoordinate"), Sheet=g.node("TextureObject", texture=sheet, sampler_type=unreal.MaterialSamplerType.SAMPLERTYPE_LINEAR_COLOR), Frame=g.each(0, 20.0), Strength=g.each(1, 1.0))
    if burns:
        made = g.code(FIRE, 3, {"Opacity": 1, "Soot": 1}, Bright=g.each(2, 1.0), **given)
        g.out(MP.MP_BASE_COLOR, made, "Soot")
        g.out(MP.MP_EMISSIVE_COLOR, g.glow((made, "return")))
    else:
        made = g.code(PUFF, 3, {"Opacity": 1, "Normal": 3}, Shade=g.each(2, 0.5), Warm=g.each(3, 0.0), **given)
        g.out(MP.MP_BASE_COLOR, made, "return")
        g.out(MP.MP_NORMAL, made, "Normal")
    g.out(MP.MP_ROUGHNESS, g.number(1.0))
    g.out(MP.MP_OPACITY, g.node("DepthFade", {"Opacity": (made, "Opacity")}, fade_distance_default=30.0 if burns else 90.0))
    g.done()


def scan(g, picture):
    """One of the scanned pictures, for shader code to read."""
    kinds = unreal.MaterialSamplerType
    return g.node("TextureObject", texture=picture, sampler_type=kinds.SAMPLERTYPE_LINEAR_COLOR if picture.get_name().endswith("Form") else kinds.SAMPLERTYPE_COLOR)


def rim(scans):
    g = Graph("M_LaserRim")
    spots = {pin: (g.node("VectorParameter", parameter_name=pin, default_value=unreal.LinearColor(0, 0, 0, 0)), "RGBA")
             for pin in ("SpotA", "SpotB", "SpotC", "SpotD", "Heat", "CharA", "CharB", "CharC", "CharD")}
    color = g.node("VertexColor")
    read = {pin: scan(g, scans[pin]) for pin in ("Rubble", "RubbleForm", "Wood", "WoodForm", "Stone", "StoneForm")}
    up = g.node("DotProduct", {"A": g.node("VertexNormalWS"), "B": g.color(0, 0, 1)})
    made = g.code(WRECK, 3, {"Base": 3, "Normal": 3, "Roughness": 1, "Occlusion": 1}, UV=g.node("TextureCoordinate"), Tint=color, Kind=(color, "A"),
                  At=g.node("LocalPosition"), Up=up, Patch=g.noise(0.012, stuck=True), Now=g.node("Time"), **read, **spots)
    g.out(MP.MP_BASE_COLOR, made, "Base")
    g.out(MP.MP_NORMAL, made, "Normal")
    g.out(MP.MP_ROUGHNESS, made, "Roughness")
    g.out(MP.MP_AMBIENT_OCCLUSION, made, "Occlusion")
    g.out(MP.MP_EMISSIVE_COLOR, g.glow((made, "return")))
    g.done()


def solid(name, dark, light, scale, roughness=0.95, instanced=False):
    g = Graph(name, **({"used_with_instanced_static_meshes": True} if instanced else {}))
    g.out(MP.MP_BASE_COLOR, g.mix(g.color(*dark), g.color(*light), g.noise(scale, stuck=True)))
    g.out(MP.MP_ROUGHNESS, g.number(roughness))
    g.done()


def bring(files, folder):
    tasks = []
    for file in files:
        task = unreal.AssetImportTask()
        for key, value in dict(filename=str(file), destination_path=folder, destination_name=file.stem,
                               automated=True, replace_existing=True, save=True).items():
            task.set_editor_property(key, value)
        tasks.append(task)
    unreal.AssetToolsHelpers.get_asset_tools().import_asset_tasks(tasks)
    made = {}
    for file in files:
        made[file.stem] = unreal.load_asset(f"{folder}/{file.stem}")
        if made[file.stem] is None:
            raise RuntimeError(f"{file.name} was not imported")
    return made


def pictures():
    """Smoke and fire as moving pictures: numbers, not colours."""
    folder = Path(__file__).resolve().parents[2] / "Resources" / "Effects"
    made = {}
    for name, sheet in bring([folder / f"T_Laser{each}.png" for each in ("Puff", "Fire", "Blast")], EFFECTS).items():
        sheet.set_editor_property("srgb", False)
        sheet.set_editor_property("compression_settings", unreal.TextureCompressionSettings.TC_BC7)
        sheet.set_editor_property("never_stream", True)
        unreal.EditorAssetLibrary.save_asset(f"{EFFECTS}/{name}", only_if_is_dirty=False)
        made[name.removeprefix("T_Laser")] = sheet
    return made


def scans():
    """Wood, plaster and rubble from Poly Haven (CC0). Form: which way it leans in red and green, how high it is in blue."""
    folder = Path(__file__).resolve().parents[2] / "Resources" / "Wreck"
    made = {}
    for name, picture in bring(sorted(folder.glob("*.jpg")), WRECKS).items():
        if name.endswith("Form"):
            picture.set_editor_property("srgb", False)
            picture.set_editor_property("compression_settings", unreal.TextureCompressionSettings.TC_BC7)
            unreal.EditorAssetLibrary.save_asset(f"{WRECKS}/{name}", only_if_is_dirty=False)
        made[name.removeprefix("T_Wreck")] = picture
    return made


def materials():
    add, opaque = unreal.BlendMode.BLEND_ADDITIVE, unreal.BlendMode.BLEND_OPAQUE
    beam("M_LaserCore", (1.0, 0.42, 0.32), 12.0, opaque, 0.45, 0.0011)
    beam("M_LaserHalo", (1.0, 0.03, 0.015), 2.5, add, 2.5, 0.007)
    glare("M_LaserFlare", (1.0, 0.3, 0.1), 5.0)
    glowing("M_LaserSpark", (1.0, 0.45, 0.1), 8.0, opaque, instanced=True)
    sheets = pictures()
    cloud("M_LaserPuff", sheets["Puff"], burns=False)
    cloud("M_LaserFire", sheets["Fire"], burns=True)
    cloud("M_LaserBlast", sheets["Blast"], burns=True)
    found = scans()
    rim(found)
    g = Graph("M_LaserGrit", used_with_instanced_static_meshes=True)
    g.out(MP.MP_BASE_COLOR, g.code(LUMP, 3, UV=g.node("TextureCoordinate"), Rubble=scan(g, found["Rubble"]), Own=g.node("PerInstanceRandom")))
    g.out(MP.MP_ROUGHNESS, g.number(0.95))
    g.done()
    solid("M_LaserShard", (0.45, 0.55, 0.58), (0.7, 0.8, 0.82), 0.1, 0.08, instanced=True)

    # Burnt marks: ragged at the edge, blackest in the middle.
    # The blend mode first: Unreal compiles after each setting, and a decal that is still opaque is an error.
    decal = dict(blend_mode=unreal.BlendMode.BLEND_TRANSLUCENT, material_domain=unreal.MaterialDomain.MD_DEFERRED_DECAL)
    g = Graph("M_LaserScorch", **decal)
    made = g.code(SCORCH, 3, {"Opacity": 1}, UV=g.node("TextureCoordinate"), Patch=g.noise(0.02), Burnt=scan(g, found["Burnt"]))
    g.out(MP.MP_BASE_COLOR, made, "return")
    g.out(MP.MP_ROUGHNESS, g.number(0.95))
    g.out(MP.MP_OPACITY, made, "Opacity")
    g.done()

    g = Graph("M_LaserSettled", **decal)
    made = g.code(SETTLED, 3, {"Opacity": 1}, UV=g.node("TextureCoordinate"), Patch=g.noise(0.004), Fine=g.noise(0.05), Fade=g.node("DecalLifetimeOpacity"))
    g.out(MP.MP_BASE_COLOR, made, "return")
    g.out(MP.MP_ROUGHNESS, g.number(0.95))
    g.out(MP.MP_OPACITY, made, "Opacity")
    g.done()

    # Still hot. The engine's lifetime node fades it out.
    g = Graph("M_LaserGlow", **decal)
    hot = g.times(g.power(g.disc(), 2.5), g.node("DecalLifetimeOpacity"))
    g.out(MP.MP_EMISSIVE_COLOR, g.glow(g.times(g.color(1.0, 0.16, 0.02), 5.0)))
    g.out(MP.MP_OPACITY, hot)
    g.done()

    # Laid over a car or tree that has burnt.
    g = Graph("M_LaserChar", blend_mode=unreal.BlendMode.BLEND_TRANSLUCENT)
    # Soot nearly everywhere, ash on it here and there.
    g.out(MP.MP_BASE_COLOR, g.mix(g.color(0.008, 0.007, 0.007), g.color(0.055, 0.05, 0.046), g.noise(0.05, -0.6, 1.0, stuck=True)))
    g.out(MP.MP_ROUGHNESS, g.number(0.9))
    g.out(MP.MP_OPACITY, g.noise(0.12, 0.84, 0.99, stuck=True))
    g.done()


def sounds():
    folder = Path(__file__).resolve().parents[2] / "Resources" / "Sounds"
    files = sorted(folder.glob("*.wav"))
    if not files:
        raise RuntimeError(f"no sounds in {folder}")
    for name, wave in bring(files, SOUNDS).items():
        if name in LOOPS:
            wave.set_editor_property("looping", True)
            unreal.EditorAssetLibrary.save_asset(f"{SOUNDS}/{name}", only_if_is_dirty=False)


def run():
    materials()
    sounds()
