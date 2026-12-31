"""Makes the laser's materials and imports its sounds. Run by ZoomiesCore; see zoomies_runner.py."""
from pathlib import Path

import unreal
import zoomies_runner

VERSION = 4
MATERIALS = "/ZoomiesLaser/Materials"
SOUNDS = "/ZoomiesLaser/Sounds"
EFFECTS = "/ZoomiesLaser/Effects"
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

# Where the beam has just cut. Each spot: its middle in the building, and how far it reaches; Heat has one number for each.
EDGE = """float4 Spots[4] = { SpotA, SpotB, SpotC, SpotD };
float Hot = 0;
for (int I = 0; I < 4; I++)
{
	Hot = max(Hot, Heat[I] * saturate(1.5f - distance(At, Spots[I].xyz) / max(Spots[I].w, 1.0f)));
}
Hot *= Rough;
""" + HEAT + "return Light * 2.0f;"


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
    g.out(MP.MP_OPACITY, g.node("DepthFade", {"InOpacity": (made, "Opacity")}, fade_distance_default=30.0 if burns else 90.0))
    g.done()


def rim():
    """Broken edges, which glow for some seconds where the beam cut them."""
    g = Graph("M_LaserRim")
    g.out(MP.MP_BASE_COLOR, g.mix(g.color(0.10, 0.075, 0.055), g.color(0.34, 0.27, 0.21), g.noise(0.08, stuck=True)))
    g.out(MP.MP_ROUGHNESS, g.number(0.95))
    spots = {pin: (g.node("VectorParameter", parameter_name=pin, default_value=unreal.LinearColor(0, 0, 0, 0)), "RGBA")
             for pin in ("SpotA", "SpotB", "SpotC", "SpotD", "Heat")}
    made = g.code(EDGE, 3, At=g.node("LocalPosition"), Rough=g.noise(0.05, 0.35, 1.25, stuck=True), **spots)
    g.out(MP.MP_EMISSIVE_COLOR, g.glow(made))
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


def materials():
    add, opaque = unreal.BlendMode.BLEND_ADDITIVE, unreal.BlendMode.BLEND_OPAQUE
    glowing("M_LaserCore", (1.0, 0.42, 0.32), 12.0, opaque)
    glowing("M_LaserHalo", (1.0, 0.03, 0.015), 2.5, add, sharp=3.0)
    glowing("M_LaserSpark", (1.0, 0.45, 0.1), 8.0, opaque, instanced=True)
    sheets = pictures()
    cloud("M_LaserPuff", sheets["Puff"], burns=False)
    cloud("M_LaserFire", sheets["Fire"], burns=True)
    cloud("M_LaserBlast", sheets["Blast"], burns=True)
    rim()
    # Plaster, mortar, splinters: the mound under a fallen house, and what flies about.
    solid("M_LaserGrit", (0.17, 0.15, 0.13), (0.43, 0.4, 0.36), 0.03, instanced=True)
    solid("M_LaserRoom", (0.42, 0.39, 0.35), (0.55, 0.52, 0.47), 0.01)
    solid("M_LaserFloor", (0.13, 0.08, 0.045), (0.24, 0.15, 0.09), 0.02, 0.6)
    solid("M_LaserShard", (0.45, 0.55, 0.58), (0.7, 0.8, 0.82), 0.1, 0.08, instanced=True)

    # Burnt marks: ragged at the edge, blackest in the middle.
    # The blend mode first: Unreal compiles after each setting, and a decal that is still opaque is an error.
    decal = dict(blend_mode=unreal.BlendMode.BLEND_TRANSLUCENT, material_domain=unreal.MaterialDomain.MD_DEFERRED_DECAL)
    g = Graph("M_LaserScorch", **decal)
    g.out(MP.MP_BASE_COLOR, g.color(0.012, 0.01, 0.009))
    g.out(MP.MP_ROUGHNESS, g.number(0.95))
    edge = g.times(g.disc(), g.noise(0.06, 0.8, 2.6))
    g.out(MP.MP_OPACITY, g.times(g.node("Saturate", {"": edge}), 0.92))
    g.done()

    # Still hot. The engine's lifetime node fades it out.
    g = Graph("M_LaserGlow", **decal)
    hot = g.times(g.power(g.disc(), 2.5), g.node("DecalLifetimeOpacity"))
    g.out(MP.MP_EMISSIVE_COLOR, g.glow(g.times(g.color(1.0, 0.16, 0.02), 5.0)))
    g.out(MP.MP_OPACITY, hot)
    g.done()

    # Laid over a car or tree that has burnt.
    g = Graph("M_LaserChar", blend_mode=unreal.BlendMode.BLEND_TRANSLUCENT)
    g.out(MP.MP_BASE_COLOR, g.color(0.012, 0.011, 0.01))
    g.out(MP.MP_ROUGHNESS, g.number(0.9))
    g.out(MP.MP_OPACITY, g.noise(0.03, 0.6, 0.97, stuck=True))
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
