"""usage: materials.py <engine> <new folder>. Runs the material script against a stand-in for the editor, then gives the shader code of
every material to the compiler that comes with Unreal, wrapped as Unreal wraps it. Finds typing errors and wrong names, not wrong looks.
usage: materials.py --dump <file>. Writes the code of every material and what feeds it as JSON, for look/look.mjs."""
import json
import subprocess
import sys
import types
from pathlib import Path

HERE = Path(__file__).resolve().parent
DUMP = sys.argv[1] == "--dump"
ENGINE, OUT = Path(sys.argv[1]) / "Engine", Path(sys.argv[2])
SCRIPT = HERE.parents[1] / "unreal/Plugins/ZoomiesWorld/Content/Python/ZoomiesWorld_setup.py"
TYPES = {"TextureCoordinate": "float2", "PixelDepth": "float", "ScalarParameter": "float", "Constant": "float", "TextureObject": "Texture2D", "TextureObjectParameter": "Texture2D", "LocalPosition": "float3",
         "PerInstanceCustomData": "float", "Time": "float", "WorldPosition": "float3", "CameraVectorWS": "float3", "SkyAtmosphereLightDirection": "float3", "SkyAtmosphereLightIlluminanceOnGround": "float3", "SkyAtmosphereViewLuminance": "float3", "Transform": "float3", "TwoSidedSign": "float", "VertexColor": "float3", "VertexNormalWS": "float3", "VectorParameter": "float3",
         "ShadowReplace": "float3", "Subtract": "float3"}
CUSTOM = {}


class Thing:
    def __init__(self, kind="", **more):
        self.__dict__.update(more, kind=kind, set={}, into={})

    def set_editor_property(self, name, value):
        self.set[name] = value

    def get_editor_property(self, name):
        return self.set.get(name)

    def get_name(self):
        return self.kind

    def __getattr__(self, name):
        if name.startswith("__"):
            raise AttributeError(name)
        return Thing(name)

    def __call__(self, *_all, **_named):
        return Thing(self.kind)

    def __enter__(self):
        return self

    def __exit__(self, *_all):
        return False


class Editing:
    @staticmethod
    def create_material_expression(material, kind, _x, _y):
        made = Thing(kind.kind.replace("MaterialExpression", ""), owner=material)
        if made.kind == "Custom":
            CUSTOM.setdefault(material.name, []).append(made)
        return made

    @staticmethod
    def connect_material_expressions(one, out, other, into):
        other.into[into] = (one, out)
        return True

    @staticmethod
    def connect_material_property(one, out, _into):
        if one.kind != "Custom":
            return True
        return out in ["", "return"] + [each.set["output_name"] for each in one.set.get("additional_outputs", [])]

    @staticmethod
    def set_material_instance_parent(_one, _parent):
        pass

    @staticmethod
    def set_material_instance_texture_parameter_value(_one, _name, _picture):
        return True

    @staticmethod
    def update_material_instance(_one):
        pass

    @staticmethod
    def recompile_material(_material):
        return []

    @staticmethod
    def delete_all_material_expressions(_material):
        pass


unreal = types.ModuleType("unreal")
unreal.__getattr__ = Thing
unreal.MaterialEditingLibrary = Editing
unreal.EditorAssetLibrary = Thing("Assets", does_asset_exist=lambda _path: False, save_loaded_asset=lambda *_all: True)
unreal.load_asset = lambda path: Thing(path)
unreal.AssetToolsHelpers = Thing("Tools", get_asset_tools=lambda: Thing("Tools", create_asset=lambda name, *_all: Thing("Material", name=name), import_asset_tasks=lambda _tasks: None))
sys.modules["unreal"] = unreal
sys.modules["zoomies_runner"] = Thing("runner")
space = {"__file__": str(SCRIPT), "__name__": "setup"}
exec(compile(SCRIPT.read_text(), str(SCRIPT), "exec"), space)
space["run"]()

SIZE = {"CMOT_FLOAT1": "float", "CMOT_FLOAT2": "float2", "CMOT_FLOAT3": "float3", "CMOT_FLOAT4": "float4"}
if DUMP:
    def plain(value):
        return value if isinstance(value, (int, float, str, bool)) else getattr(value, "kind", None) or str(value)

    def source(one, out):
        return {"kind": one.kind, "out": out, "set": {name: plain(value) for name, value in one.set.items()}, "into": {name: source(*each) for name, each in one.into.items()}}
    OUT.write_text(json.dumps({material: [{"code": one.set["code"], "type": SIZE[one.set["output_type"].kind],
                                           "inputs": {each.set["input_name"]: source(*one.into[each.set["input_name"]]) for each in one.set["inputs"]},
                                           "outputs": {each.set["output_name"]: SIZE[each.set["output_type"].kind] for each in one.set.get("additional_outputs", [])}} for one in nodes]
                               for material, nodes in CUSTOM.items()}))
    sys.exit()


def typed(source):
    """What a switch or an interpolator hands on is what it was given."""
    if source.kind == "ShadowReplace":
        return typed(source.into["Default"][0])
    if source.kind == "VertexInterpolator":
        inner, out = source.into["VS"]
        return next((SIZE[each.set["output_type"].kind] for each in inner.set.get("additional_outputs", []) if each.set["output_name"] == out), None) or typed(inner)
    return TYPES[source.kind]


files = []
for material, nodes in CUSTOM.items():
    for index, one in enumerate(nodes):
        taken, given, before = [], [], ["struct FMaterialPixelParameters { float4 SvPosition; };\n#define Texture2DSample(T, S, UV) T.Sample(S, UV)\n#define Texture2DSampleGrad(T, S, UV, X, Y) T.SampleGrad(S, UV, X, Y)"]
        for each in one.set["inputs"]:
            name = each.set["input_name"]
            source, out = one.into[name]
            kind = "float" if out in ("R", "G", "B", "A") else "float3" if out == "RGB" else "float4" if out == "RGBA" else typed(source)
            if kind == "Texture2D":
                before.append(f"Texture2D {name}In; SamplerState {name}SamplerIn;")
                taken.append(f"Texture2D {name}, SamplerState {name}Sampler")
                given.append(f"{name}In, {name}SamplerIn")
            else:
                before.append(f"{kind} {name}In;")
                taken.append(f"{kind} {name}")
                # What comes from the mesh changes from pixel to pixel.
                given.append(f"{name}In * Parameters.SvPosition.x")
        body, sums = [], []
        for each in one.set.get("additional_outputs", []):
            name, kind = each.set["output_name"], SIZE[each.set["output_type"].kind]
            taken.append(f"inout {kind} {name}")
            given.append(name)
            body.append(f"{kind} {name} = 0;")
            sums.append(f"+ dot({name}, 1)")
        kind = SIZE[one.set["output_type"].kind]
        file = OUT / f"{material}-{index}.hlsl"
        file.write_text("\n".join(before) + f"\n{kind} CustomExpression0(FMaterialPixelParameters Parameters, {', '.join(taken)})\n{{\n{one.set['code']}\n}}\n"
                        f"float4 Main(float4 At : SV_Position) : SV_Target\n{{\nFMaterialPixelParameters Parameters; Parameters.SvPosition = At;\n{' '.join(body)}\n"
                        f"float4 Sum = dot(CustomExpression0(Parameters, {', '.join(given)}), 1);\nreturn Sum {' '.join(sums)};\n}}\n")
        files.append(str(file))

include = ENGINE / "Source/ThirdParty/ShaderConductor/ShaderConductor/External/DirectXShaderCompiler/include"
subprocess.run(["clang++", "-std=c++17", "-fms-extensions", "-w", f"-I{include}", str(HERE / "hlsl.cpp"), "-o", str(OUT / "hlsl"), "-ldl"], check=True)
sys.exit(subprocess.run([str(OUT / "hlsl"), str(ENGINE / "Binaries/ThirdParty/ShaderConductor/Linux/x86_64-unknown-linux-gnu/libdxcompiler.so"), *files]).returncode)
