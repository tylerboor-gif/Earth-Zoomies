"""Makes the quest's materials and imports its sounds. Run by ZoomiesCore; see zoomies_runner.py."""
from pathlib import Path

import unreal
import zoomies_runner

VERSION = 2
MATERIALS = "/ZoomiesQuest/Materials"
SOUNDS = "/ZoomiesQuest/Sounds"

lib = unreal.MaterialEditingLibrary
MP = unreal.MaterialProperty

# In all of these: 1.0f, never 1.0, or Mac shaders fail. Tests/look.mjs draws the same code in a browser.
NOISE = """
struct Noises
{
	float Hash(float2 P) { return frac(sin(dot(P, float2(127.1f, 311.7f))) * 43758.5453f); }
	float Smooth(float2 P, float Round)
	{
		float2 I = floor(P), F = frac(P);
		F = F * F * (3.0f - 2.0f * F);
		float2 A = float2(fmod(I.x, Round), I.y), B = float2(fmod(I.x + 1.0f, Round), I.y);
		return lerp(lerp(Hash(A), Hash(B), F.x), lerp(Hash(A + float2(0.0f, 1.0f)), Hash(B + float2(0.0f, 1.0f)), F.x), F.y);
	}
};
Noises N;
"""
# A turned flame: U goes around, V from the foot (0) to the tip (1). Facing is 1 where the surface looks at the camera.
FIRE = NOISE + """
float2 P = float2(UV.x * 9.0f, UV.y * 3.0f - Time * 2.1f);
float Lick = N.Smooth(P, 9.0f) * 0.62f + N.Smooth(P * 2.0f + float2(0.0f, Time * 0.9f), 18.0f) * 0.38f;
// Thin towards its edge and its tip, where the noise tears it into tongues.
float Thick = saturate(Facing) * 1.5f - UV.y * 0.75f;
float Body = smoothstep(0.35f, 1.15f, Lick * 1.7f + Thick * 0.7f - 0.2f) * smoothstep(0.0f, 0.1f, UV.y);
return lerp(Color.rgb, float3(1.0f, 0.8f, 0.4f), Body * Body * 0.35f) * Body * Strength;
"""
# A shaft of light: U across, V from the ground up.
SHAFT = """
float Soft = pow(saturate(1.0f - abs(UV.x * 2.0f - 1.0f)), 1.7f);
float Ribbons = 0.7f + 0.3f * sin(UV.x * 19.0f + UV.y * 9.0f - Time * 2.2f);
float Rise = 0.75f + 0.25f * sin(UV.y * 40.0f - Time * 3.0f);
return Color.rgb * Soft * Ribbons * Rise * pow(saturate(1.0f - UV.y), 1.5f) * Strength;
"""
# The light in a ring: U from the middle to the edge, V around.
VEIL = """
float Turn = UV.y * 6.28318f;
float Swirl = 0.5f + 0.5f * sin(Turn * 3.0f + UV.x * 7.0f - Time * 2.6f);
float Edge = pow(saturate(UV.x), 5.0f);
return Color.rgb * (Edge * 0.9f + Swirl * 0.16f * UV.x) * Strength;
"""
# The glow around something bright: U from the middle to the edge.
GLOW = """
float Out = saturate(1.0f - UV.x);
return Color.rgb * (Out * Out * 0.35f + pow(Out, 5.0f) * 0.65f) * Strength;
"""
# The light inside a cut stone: strongest along the ridges and where a face looks at the camera, with a slow shimmer through it.
STONE = """
float Shimmer = 0.85f + 0.15f * sin(UV.x * 17.0f + UV.y * 11.0f - Time * 1.7f);
float Inner = Corner.r * Corner.r * (0.55f + 0.45f * saturate(Facing)) * Shimmer;
return lerp(Color.rgb, float3(1.0f, 0.95f, 0.85f), Inner * 0.35f) * Inner * Strength;
"""
# The fire behind him: U across, V from his boots back. The corners say how much of it burns.
TAIL = NOISE + """
float Lick = N.Smooth(float2(UV.x * 4.0f, UV.y * 9.0f - Time * 9.0f), 64.0f);
float Soft = pow(saturate(1.0f - abs(UV.x * 2.0f - 1.0f)), 1.3f);
float Body = saturate(Lick * 1.3f + 0.45f - UV.y * 0.9f) * Soft * Corner.r;
return lerp(Color.rgb, float3(1.0f, 0.93f, 0.75f), saturate(1.0f - UV.y * 3.5f) * Soft) * Body * Strength;
"""


class Graph:
    """A material being written. Each method adds a node and returns it."""

    def __init__(self, name, **settings):
        self.path = f"{MATERIALS}/{name}"
        # An existing one is emptied and written again, so whatever uses it stays joined to it.
        self.material = unreal.load_asset(self.path) if unreal.EditorAssetLibrary.does_asset_exist(self.path) else None
        if self.material is None:
            self.material = unreal.AssetToolsHelpers.get_asset_tools().create_asset(name, MATERIALS, unreal.Material, unreal.MaterialFactoryNew())
        if self.material is None:
            raise RuntimeError(f"could not make {self.path}")
        lib.delete_all_material_expressions(self.material)
        for key, value in settings.items():
            self.material.set_editor_property(key, value)
        self.count = 0

    def node(self, kind, inputs=None, /, **settings):
        self.count += 1
        made = lib.create_material_expression(self.material, getattr(unreal, "MaterialExpression" + kind), -220 * (self.count % 6) - 220, 150 * (self.count // 6))
        for key, value in settings.items():
            made.set_editor_property(key, value)
        for pin, source in (inputs or {}).items():
            if not lib.connect_material_expressions(source, "", made, pin):
                raise RuntimeError(f"{self.path}: {kind} has no pin {pin!r}")
        return made

    def number(self, name, value):
        return self.node("ScalarParameter", parameter_name=name, default_value=value)

    def color(self):
        return self.node("VectorParameter", parameter_name="Color", default_value=unreal.LinearColor(1, 0.6, 0.15, 1))

    def code(self, code, **inputs):
        pins = []
        for name in inputs:
            pin = unreal.CustomInput()
            pin.set_editor_property("input_name", name)
            pins.append(pin)
        return self.node("Custom", inputs, code=code, output_type=unreal.CustomMaterialOutputType.CMOT_FLOAT3, inputs=pins)

    def out(self, prop, source):
        # The first output of a custom node is called "return" in some versions.
        if not lib.connect_material_property(source, "", prop) and not lib.connect_material_property(source, "return", prop):
            raise RuntimeError(f"{self.path}: could not connect {prop}")

    def shine(self, light):
        """Light as bright on the screen by day as by night: 1 is about white."""
        self.out(MP.MP_EMISSIVE_COLOR, self.node("EyeAdaptationInverse", {"": light}))

    def done(self):
        zoomies_runner.compile_material(self.material)
        if not unreal.EditorAssetLibrary.save_asset(self.path, only_if_is_dirty=False):
            raise RuntimeError(f"could not save {self.path}")


def materials():
    unlit = dict(shading_model=unreal.MaterialShadingModel.MSM_UNLIT, two_sided=True)
    air = dict(blend_mode=unreal.BlendMode.BLEND_ADDITIVE, **unlit)

    # Signs, rings, lightning: plain light, darker on the edges of a plate.
    g = Graph("M_Quest_Light", **unlit)
    g.shine(g.code("return Color.rgb * Corner.r * Strength;", Color=g.color(), Corner=g.node("VertexColor"), Strength=g.number("Strength", 1.0)))
    g.done()

    # The signs: polished stone that the sun of the place lights, with a light of its own inside. Strength is that light.
    g = Graph("M_Quest_Stone", two_sided=True)
    color = g.color()
    g.out(MP.MP_BASE_COLOR, g.code("return Color.rgb * 0.7f + 0.02f;", Color=color))
    g.out(MP.MP_METALLIC, g.node("Constant", r=0.0))
    g.out(MP.MP_SPECULAR, g.node("Constant", r=0.9))
    g.out(MP.MP_ROUGHNESS, g.node("Constant", r=0.16))
    facing = g.node("DotProduct", {"A": g.node("PixelNormalWS"), "B": g.node("CameraVectorWS")})
    g.shine(g.code(STONE, UV=g.node("TextureCoordinate"), Time=g.node("Time"), Facing=g.node("Abs", {"": facing}), Corner=g.node("VertexColor"), Color=color, Strength=g.number("Strength", 0.5)))
    g.done()

    # Bronze. Strength makes it glow as if hot.
    g = Graph("M_Quest_Metal", two_sided=True)
    color = g.color()
    g.out(MP.MP_BASE_COLOR, color)
    g.out(MP.MP_METALLIC, g.node("Constant", r=1.0))
    g.out(MP.MP_ROUGHNESS, g.node("Constant", r=0.32))
    g.shine(g.code("return Color.rgb * Strength;", Color=color, Strength=g.number("Strength", 0.0)))
    g.done()

    g = Graph("M_Quest_Fire", **air)
    facing = g.node("DotProduct", {"A": g.node("PixelNormalWS"), "B": g.node("CameraVectorWS")})
    g.shine(g.code(FIRE, UV=g.node("TextureCoordinate"), Time=g.node("Time"), Facing=g.node("Abs", {"": facing}), Color=g.color(), Strength=g.number("Strength", 2.0)))
    g.done()

    for name, code in (("M_Quest_Shaft", SHAFT), ("M_Quest_Veil", VEIL), ("M_Quest_Glow", GLOW)):
        g = Graph(name, **air)
        g.shine(g.code(code, UV=g.node("TextureCoordinate"), Time=g.node("Time"), Color=g.color(), Strength=g.number("Strength", 0.5)))
        g.done()

    g = Graph("M_Quest_Tail", **air)
    g.shine(g.code(TAIL, UV=g.node("TextureCoordinate"), Time=g.node("Time"), Corner=g.node("VertexColor"), Color=g.color(), Strength=g.number("Strength", 3.0)))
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
        if unreal.load_asset(f"{SOUNDS}/{file.stem}") is None:
            raise RuntimeError(f"{file.name} was not imported")


def run():
    materials()
    sounds()
