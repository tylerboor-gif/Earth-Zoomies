"""Makes the laser's materials and imports its sounds. Run by ZoomiesCore; see zoomies_runner.py."""
from pathlib import Path

import unreal
import zoomies_runner

VERSION = 3
MATERIALS = "/ZoomiesLaser/Materials"
SOUNDS = "/ZoomiesLaser/Sounds"
LOOPS = {"Hum", "Sizzle"}

lib = unreal.MaterialEditingLibrary
MP = unreal.MaterialProperty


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

    def node(self, kind, inputs=None, **settings):
        self.count += 1
        made = lib.create_material_expression(self.material, getattr(unreal, "MaterialExpression" + kind),
                                              -200 * (self.count % 7) - 200, 140 * (self.count // 7))
        for key, value in settings.items():
            made.set_editor_property(key, value)
        for pin, source in (inputs or {}).items():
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

    def out(self, prop, source):
        if not lib.connect_material_property(source, "", prop):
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


def puff(name, rgb, opacity):
    g = Graph(name, blend_mode=unreal.BlendMode.BLEND_TRANSLUCENT, used_with_instanced_static_meshes=True,
              translucency_lighting_mode=unreal.TranslucencyLightingMode.TLM_VOLUMETRIC_DIRECTIONAL)
    g.out(MP.MP_BASE_COLOR, g.color(*rgb))
    ragged = g.times(g.power(g.facing(), 2.0), g.noise(0.03, 0.35, 1.0))
    g.out(MP.MP_OPACITY, g.times(ragged, opacity))
    g.done()


def solid(name, dark, light, scale, roughness=0.95, instanced=False):
    g = Graph(name, **({"used_with_instanced_static_meshes": True} if instanced else {}))
    g.out(MP.MP_BASE_COLOR, g.mix(g.color(*dark), g.color(*light), g.noise(scale, stuck=True)))
    g.out(MP.MP_ROUGHNESS, g.number(roughness))
    g.done()


def materials():
    add, opaque = unreal.BlendMode.BLEND_ADDITIVE, unreal.BlendMode.BLEND_OPAQUE
    glowing("M_LaserCore", (1.0, 0.42, 0.32), 12.0, opaque)
    glowing("M_LaserHalo", (1.0, 0.03, 0.015), 2.5, add, sharp=3.0)
    glowing("M_LaserSpark", (1.0, 0.45, 0.1), 8.0, opaque, instanced=True)
    glowing("M_LaserFlame", (1.0, 0.28, 0.04), 2.5, add, sharp=1.6, instanced=True)
    puff("M_LaserSmoke", (0.06, 0.055, 0.05), 0.5)
    puff("M_LaserSteam", (0.85, 0.88, 0.9), 0.35)
    solid("M_LaserRim", (0.10, 0.075, 0.055), (0.34, 0.27, 0.21), 0.08, instanced=True)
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
    tasks = []
    for file in files:
        task = unreal.AssetImportTask()
        for key, value in dict(filename=str(file), destination_path=SOUNDS, destination_name=file.stem,
                               automated=True, replace_existing=True, save=True).items():
            task.set_editor_property(key, value)
        tasks.append(task)
    unreal.AssetToolsHelpers.get_asset_tools().import_asset_tasks(tasks)
    for file in files:
        wave = unreal.load_asset(f"{SOUNDS}/{file.stem}")
        if wave is None:
            raise RuntimeError(f"{file.name} was not imported")
        if file.stem in LOOPS:
            wave.set_editor_property("looping", True)
            unreal.EditorAssetLibrary.save_asset(f"{SOUNDS}/{file.stem}", only_if_is_dirty=False)


def run():
    materials()
    sounds()
