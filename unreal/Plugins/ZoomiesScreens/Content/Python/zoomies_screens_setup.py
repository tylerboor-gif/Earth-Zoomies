"""Makes the picture of the Earth behind the welcome screen: a material for the interface, and the photo of the Earth.

Run by zoomies_runner (see ZoomiesCore). The drawing itself is in Art/globe.hlsl.
"""
from pathlib import Path

VERSION = 1
HOME = "/ZoomiesScreens/Globe"
ART = Path(__file__).resolve().parents[2] / "Art"

# The names of the material's numbers, with values to look at it in the editor. ZoomiesTitleGlobe.cpp sets them.
NUMBERS = {"Aspect": 1.6, "Lat": 0.42, "Lon": -1.6, "Distance": 7.0, "Radius": 1.0, "X": 0.67, "Y": 0.0}


def code():
    body = (ART / "globe.hlsl").read_text()
    body = body.replace("EARTH(Map, AlongX, AlongY)", "Texture2DSampleGrad(Earth, EarthSampler, Map, AlongX, AlongY).rgb")
    return "const float4 Eye = float4(EyeLat, EyeLon, EyeDistance, EyeRadius);\nconst float2 Place = float2(EyeX, EyeY);\n" + body


def pin(name):
    return name if name == "Aspect" else f"Eye{name}"


def run():
    import unreal
    import zoomies_runner

    edit, library = unreal.MaterialEditingLibrary, unreal.EditorAssetLibrary
    tools = unreal.AssetToolsHelpers.get_asset_tools()

    task = unreal.AssetImportTask()
    task.filename = str(ART / "Earth.jpg")
    task.destination_path = HOME
    task.destination_name = "T_Earth"
    task.automated = True
    task.replace_existing = True
    task.save = True
    tools.import_asset_tasks([task])
    earth = library.load_asset(f"{HOME}/T_Earth")
    if not earth:
        raise RuntimeError("The photo of the Earth did not import")
    # A plain sampler does not fit a virtual texture, and the first picture of the game must not come in blurred.
    earth.set_editor_property("virtual_texture_streaming", False)
    earth.set_editor_property("never_stream", True)
    earth.set_editor_property("srgb", True)
    # Or Antarctica's snow would shine through at the North Pole.
    earth.set_editor_property("address_y", unreal.TextureAddress.TA_CLAMP)
    library.save_loaded_asset(earth, False)

    if library.does_asset_exist(f"{HOME}/M_Globe"):
        library.delete_asset(f"{HOME}/M_Globe")
    material = tools.create_asset("M_Globe", HOME, unreal.Material, unreal.MaterialFactoryNew())
    material.set_editor_property("blend_mode", unreal.BlendMode.BLEND_TRANSLUCENT)
    material.set_editor_property("material_domain", unreal.MaterialDomain.MD_UI)

    def node(kind, x, y, **settings):
        made = edit.create_material_expression(material, kind, x, y)
        for key, value in settings.items():
            made.set_editor_property(key, value)
        return made

    def join(source, target, name, output=""):
        if not edit.connect_material_expressions(source, output, target, name):
            raise RuntimeError(f"M_Globe: no input {name}")

    inputs = ["UV", "Earth"] + [pin(name) for name in NUMBERS]
    made_inputs = []
    for name in inputs:
        one = unreal.CustomInput()
        one.set_editor_property("input_name", name)
        made_inputs.append(one)
    globe = node(unreal.MaterialExpressionCustom, -400, 0, code=code(), description="Globe",
                 output_type=unreal.CustomMaterialOutputType.CMOT_FLOAT3, inputs=made_inputs)
    join(node(unreal.MaterialExpressionTextureCoordinate, -900, -200), globe, "UV")
    join(node(unreal.MaterialExpressionTextureObject, -900, -60, texture=earth), globe, "Earth")
    for row, (name, value) in enumerate(NUMBERS.items()):
        join(node(unreal.MaterialExpressionScalarParameter, -900, 100 + 90 * row, parameter_name=name, default_value=value), globe, pin(name))
    # Slate fades a widget through this colour.
    fade = node(unreal.MaterialExpressionVertexColor, -400, 400)
    if not edit.connect_material_property(globe, "", unreal.MaterialProperty.MP_EMISSIVE_COLOR):
        raise RuntimeError("M_Globe: no colour")
    if not edit.connect_material_property(fade, "A", unreal.MaterialProperty.MP_OPACITY):
        raise RuntimeError("M_Globe: no opacity")
    zoomies_runner.compile_material(material)
    if not library.save_loaded_asset(material, False):
        raise RuntimeError("M_Globe could not be saved")
