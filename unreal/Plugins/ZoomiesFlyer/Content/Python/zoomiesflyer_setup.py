"""Brings the flyer into Unreal: textures, materials, four skeletal meshes, and his moves.

Run by zoomies_runner (see ZoomiesCore). The source files are too large for Git: they come in the
folder Plugins/ZoomiesFlyer/Art, made by tools/flyer/unreal (see the README beside this plugin).
"""
import shutil
from pathlib import Path

import unreal
import zoomies_runner

VERSION = 10
ROOT = "/ZoomiesFlyer/Flyer"
ART = Path(__file__).resolve().parents[2] / "Art"

edit = unreal.MaterialEditingLibrary
library = unreal.EditorAssetLibrary
Sampler = unreal.MaterialSamplerType
Property = unreal.MaterialProperty
Usage = unreal.MaterialUsage


def bring(source, folder, options=None, factory=None):
    task = unreal.AssetImportTask()
    task.filename = str(source)
    task.destination_path = f"{ROOT}/{folder}"
    task.destination_name = source.stem
    task.automated = True
    task.replace_existing = True
    task.save = True
    if options:
        task.options = options
    if factory:
        task.factory = factory
    unreal.AssetToolsHelpers.get_asset_tools().import_asset_tasks([task])
    asset = library.load_asset(f"{ROOT}/{folder}/{source.stem}")
    if not asset:
        raise RuntimeError(f"{source.name} did not import")
    return asset


def keep(asset):
    if not library.save_loaded_asset(asset, False):
        raise RuntimeError(f"{asset.get_name()} could not be saved")


# --- Textures -----------------------------------------------------------------

def bring_textures():
    found = {}
    for source in sorted((ART / "Textures").glob("*.png")):
        texture = bring(source, "Textures")
        kind = source.stem.rsplit("_", 1)[1]
        compression = unreal.TextureCompressionSettings
        # The plain samplers in the materials do not fit virtual textures.
        texture.set_editor_property("virtual_texture_streaming", False)
        texture.set_editor_property("compression_settings", {
            "BC": compression.TC_DEFAULT, "N": compression.TC_NORMALMAP}.get(kind, compression.TC_MASKS))
        texture.set_editor_property("srgb", kind == "BC")
        # He is always in the picture and at times fills it. Loaded by need, his sleeves came as a blur in the first fall.
        texture.set_editor_property("never_stream", True)
        library.save_loaded_asset(texture)
        found[source.stem.replace("T_Flyer_", "")] = texture
    return found


# --- Materials ------------------------------------------------------------------

class Builder:
    """A short way to write a material graph."""

    def __init__(self, name, usages=(), **settings):
        tools = unreal.AssetToolsHelpers.get_asset_tools()
        self.material = tools.create_asset(f"M_Flyer_{name}", f"{ROOT}/Materials", unreal.Material, unreal.MaterialFactoryNew())
        for key, value in settings.items():
            self.material.set_editor_property(key, value)
        for usage in (Usage.MATUSAGE_SKELETAL_MESH, *usages):
            edit.set_base_material_usage(self.material, usage)
        self.row = 0

    def node(self, kind, **settings):
        self.row += 1
        made = edit.create_material_expression(self.material, kind, -300 * (1 + self.row % 5), 160 * self.row)
        for key, value in settings.items():
            made.set_editor_property(key, value)
        return made

    def join(self, source, target, pin="", output=""):
        if not edit.connect_material_expressions(source, output, target, pin):
            raise RuntimeError(f"{self.material.get_name()}: no input {pin!r} on {target.get_class().get_name()}")

    def out(self, source, prop, output=""):
        if not edit.connect_material_property(source, output, prop):
            raise RuntimeError(f"{self.material.get_name()}: could not set {prop}")

    def picture(self, texture, name, kind, coordinates=None, softer=0):
        made = self.node(unreal.MaterialExpressionTextureSampleParameter2D, parameter_name=name, texture=texture, sampler_type=kind)
        if softer:
            made.set_editor_property("mip_value_mode", unreal.TextureMipValueMode.TMVM_MIP_BIAS)
            made.set_editor_property("const_mip_value", softer)
        if coordinates:
            self.join(coordinates, made, "UVs")
        return made

    def number(self, name, value):
        return self.node(unreal.MaterialExpressionScalarParameter, parameter_name=name, default_value=value)

    def color(self, name, *rgb):
        return self.node(unreal.MaterialExpressionVectorParameter, parameter_name=name, default_value=unreal.LinearColor(*rgb, 1))

    def math(self, kind, a, b, a_out="", b_out=""):
        made = self.node(kind)
        self.join(a, made, "A", a_out)
        self.join(b, made, "B", b_out)
        return made

    def times(self, a, b, a_out="", b_out=""):
        return self.math(unreal.MaterialExpressionMultiply, a, b, a_out, b_out)

    def plus(self, a, b, a_out="", b_out=""):
        return self.math(unreal.MaterialExpressionAdd, a, b, a_out, b_out)

    def blend(self, a, b, share, share_out=""):
        made = self.math(unreal.MaterialExpressionLinearInterpolate, a, b)
        self.join(share, made, "Alpha", share_out)
        return made

    def done(self):
        edit.layout_material_expressions(self.material)
        zoomies_runner.compile_material(self.material)
        library.save_loaded_asset(self.material)
        return self.material


# For everything on a mesh that has a shape to change into: the face on one, the fists on the other.
MORPH = Usage.MATUSAGE_MORPH_TARGETS


def painted(textures, part, usages=(), weave=False, tint=None, relief=None, **settings):
    """Color, normal, and occlusion, roughness and metal from the painted pictures."""
    b = Builder(part, usages, **settings)
    color = b.picture(textures[f"{part}_BC"], "Color", Sampler.SAMPLERTYPE_COLOR)
    normal = b.picture(textures[f"{part}_N"], "Normal", Sampler.SAMPLERTYPE_NORMAL)
    surface = b.picture(textures[f"{part}_ORM"], "Surface", Sampler.SAMPLERTYPE_MASKS)
    if weave:
        # The threads themselves, from the scan. The second UV set runs along the cloth, one tile in 27 cm.
        # Only for his own eyes: from a step away the threads are finer than the picture and drew rings on his shoulders.
        away = b.node(unreal.MaterialExpressionSmoothStep, const_min=70, const_max=160)
        b.join(b.node(unreal.MaterialExpressionPixelDepth), away, "Value")
        near = b.node(unreal.MaterialExpressionOneMinus)
        b.join(away, near)
        cloth = b.node(unreal.MaterialExpressionTextureCoordinate, coordinate_index=1)
        threads = b.picture(textures["Weave_Mask"], "Weave", Sampler.SAMPLERTYPE_MASKS, cloth, 1)
        lit = b.times(threads, b.number("WeaveBrightness", 2.5), "R")
        one = b.node(unreal.MaterialExpressionConstant, r=1.0)
        color = b.times(color, b.blend(one, lit, b.times(near, b.number("WeaveContrast", .62))))
        tilt = b.picture(textures["Weave_N"], "WeaveNormal", Sampler.SAMPLERTYPE_NORMAL, cloth, 1)
        flat = b.node(unreal.MaterialExpressionConstant3Vector, constant=unreal.LinearColor(1.5, 1.5, 0, 0))
        normal = b.plus(normal, b.times(b.times(tilt, flat), near))
    if relief is not None:
        smooth = b.node(unreal.MaterialExpressionConstant3Vector, constant=unreal.LinearColor(0, 0, 1, 0))
        normal = b.blend(smooth, normal, b.number("Relief", relief))
    if tint:
        color = b.times(color, b.color("Tint", *tint))
    b.out(color, Property.MP_BASE_COLOR)
    b.out(normal, Property.MP_NORMAL)
    b.out(surface, Property.MP_AMBIENT_OCCLUSION, "R")
    b.out(surface, Property.MP_ROUGHNESS, "G")
    b.out(surface, Property.MP_METALLIC, "B")
    return b


def make_materials(textures):
    made = {}
    for part in ("Jacket", "Collar"):
        made[part] = painted(textures, part, (MORPH,), weave=True, two_sided=True).done()
    # Soft cloth: a violet bloom where it turns away from you.
    b = painted(textures, "Pants", tint=(.37, .66, .72), two_sided=True, shading_model=unreal.MaterialShadingModel.MSM_CLOTH)
    b.out(b.color("Fuzz", .042, .018, .075), Property.MP_SUBSURFACE_COLOR)
    b.out(b.number("Cloth", .5), Property.MP_CUSTOM_DATA0)
    made["Pants"] = b.done()
    # Washed cotton. With all of the picture's relief and a common shine, black cloth looks like latex in the sun.
    b = painted(textures, "Tee", (MORPH,), tint=(1.7, 1.65, 1.6), relief=.35, two_sided=True)
    b.out(b.number("Specular", .15), Property.MP_SPECULAR)
    made["Tee"] = b.done()
    made["Shoes"] = painted(textures, "Shoes", (MORPH,)).done()
    made["Skin"] = painted(textures, "Skin", (MORPH,), tint=(.85, .91, 1.22), shading_model=unreal.MaterialShadingModel.MSM_SUBSURFACE_PROFILE).done()

    # LaserGlow, 0 to 1, lights the irises. Undoing the exposure keeps them as bright at noon as at night.
    b = painted(textures, "Eyes", (MORPH,))
    iris = b.picture(textures["Eyes_Glow"], "Iris", Sampler.SAMPLERTYPE_MASKS)
    glow = b.times(b.times(iris, b.number("LaserGlow", 0.0), "R"), b.number("LaserBrightness", 8.0))
    glow = b.times(glow, b.node(unreal.MaterialExpressionEyeAdaptationInverse))
    b.out(b.times(glow, b.color("LaserColor", 1.0, .06, .02)), Property.MP_EMISSIVE_COLOR)
    made["Eyes"] = b.done()

    # Only the thicker hairs of the brows and a lighter brown, or they turn into two black bars.
    for part, clip, light in (("Brows", .52, 2.2), ("Lashes", .3, 1.0)):
        b = Builder(part, (MORPH,), two_sided=True, blend_mode=unreal.BlendMode.BLEND_MASKED, opacity_mask_clip_value=clip)
        hairs = b.picture(textures[f"{part}_BC"], "Color", Sampler.SAMPLERTYPE_COLOR)
        b.out(b.times(hairs, b.number("Light", light)), Property.MP_BASE_COLOR)
        b.out(hairs, Property.MP_OPACITY_MASK, "A")
        b.out(b.number("Roughness", .85), Property.MP_ROUGHNESS)
        made[part] = b.done()

    b = Builder("Metal", (MORPH,))
    b.out(b.color("Color", .391, .191, .069), Property.MP_BASE_COLOR)
    b.out(b.node(unreal.MaterialExpressionConstant, r=1.0), Property.MP_METALLIC)
    b.out(b.number("Roughness", .36), Property.MP_ROUGHNESS)
    made["Metal"] = b.done()

    # Hair. The picture holds brightness (R), depth in the lock (G) and coverage (A). The vertex color holds
    # the place along the lock (R), a random number per lock (G) and openness to the light (B).
    b = Builder("Hair", two_sided=True, blend_mode=unreal.BlendMode.BLEND_MASKED, opacity_mask_clip_value=.4,
                shading_model=unreal.MaterialShadingModel.MSM_HAIR)
    locks = b.picture(textures["Hair_Mask"], "Locks", Sampler.SAMPLERTYPE_MASKS)
    lock = b.node(unreal.MaterialExpressionVertexColor)
    number = lambda value: b.node(unreal.MaterialExpressionConstant, r=value)
    tone = b.plus(b.times(locks, number(.80), "R"), b.times(lock, number(.34), "G"))
    tone = b.plus(b.plus(tone, b.times(lock, number(.16), "R")), number(-.10))
    clear = b.node(unreal.MaterialExpressionSaturate)
    b.join(tone, clear)
    brown = b.blend(b.color("Dark", .0025, .0010, .0004), b.color("Light", .0150, .0055, .0027), clear)
    # Unreal shows hair in about the square root of this color, so it has to be darker and redder than hair is: set by
    # pictures of number 6 in its own sun. Hair also gives back about five times as much of the sky as of the sun, and
    # turned grey in the shade: occlusion holds only the sky back, and little specular keeps the sky's white off it.
    b.out(brown, Property.MP_BASE_COLOR)
    b.out(b.blend(number(.13), number(.56), lock, "B"), Property.MP_AMBIENT_OCCLUSION)
    b.out(b.number("Roughness", .42), Property.MP_ROUGHNESS)
    b.out(b.number("Specular", .12), Property.MP_SPECULAR)
    # Hair reads this pin as the light scattered inside it. At 0 it is almost black.
    b.out(b.number("Scatter", .50), Property.MP_METALLIC)
    # And the normal as the way the strand runs, toward the root. The sign undoes the flip on back faces.
    strand = b.node(unreal.MaterialExpressionConstant3Vector, constant=unreal.LinearColor(0, -1, 0, 0))
    b.out(b.times(strand, b.node(unreal.MaterialExpressionTwoSidedSign)), Property.MP_NORMAL)
    b.out(locks, Property.MP_OPACITY_MASK, "A")
    made["Hair"] = b.done()
    make_chute()
    return made


# U is the cell plus 20 for each part (top, underside, rib, slider, drogue, strap, cord), V runs front to back.
CHUTE = """
struct Cloth {
  float hash(float2 p) { return frac(sin(dot(p, float2(127.1f, 311.7f))) * 43758.5453f); }
  float noise(float2 p) {
    float2 i = floor(p), f = frac(p);
    f = f * f * (3.0f - 2.0f * f);
    return lerp(lerp(hash(i), hash(i + float2(1.0f, 0.0f)), f.x), lerp(hash(i + float2(0.0f, 1.0f)), hash(i + float2(1.0f, 1.0f)), f.x), f.y);
  }
} cloth;
float part = floor(UV.x / 20.0f + 0.001f);
float across = UV.x - part * 20.0f, along = UV.y;
float side = abs(floor(across) - 4.0f);
float3 navy = float3(0.0160f, 0.0296f, 0.0782f), orange = float3(0.6867f, 0.0953f, 0.0116f), cream = float3(0.8228f, 0.7379f, 0.5520f);
float3 dye = side > 3.5f ? navy : side > 2.5f ? cream : orange;
float hem = smoothstep(0.835f, 0.840f, along), band = smoothstep(0.755f, 0.760f, along) * (1.0f - hem);
if (side < 2.5f) dye = lerp(lerp(dye, cream, band), navy, hem);
if (part > 1.5f) dye = part < 2.5f ? cream * 0.8f : part < 3.5f ? navy : part < 4.5f ? orange : part < 5.5f ? navy : float3(0.70f, 0.68f, 0.62f);
float near = min(frac(across), 1.0f - frac(across));
float seam = part < 1.5f ? 1.0f - smoothstep(0.018f, 0.018f + max(fwidth(UV.x), 0.012f), near) : 0.0f;
float2 spot = float2(across, along * 3.2f) + part * 9.0f;
dye *= (1.0f - 0.34f * seam) * (0.93f + 0.13f * cloth.noise(spot * 1.7f));
float bits = cloth.noise(spot * 5.0f) * 0.7f + cloth.noise(spot * 17.0f) * 0.3f;
return float4(dye, bits - Fray * 1.1f + 0.05f < 0.0f ? 0.0f : 1.0f);
"""


def make_chute():
    b = Builder("Chute", two_sided=True, blend_mode=unreal.BlendMode.BLEND_MASKED,
                shading_model=unreal.MaterialShadingModel.MSM_TWO_SIDED_FOLIAGE)
    inputs = []
    for name in ("UV", "Fray"):
        pin = unreal.CustomInput()
        pin.set_editor_property("input_name", name)
        inputs.append(pin)
    cloth = b.node(unreal.MaterialExpressionCustom, code=CHUTE, inputs=inputs, output_type=unreal.CustomMaterialOutputType.CMOT_FLOAT4)
    b.join(b.node(unreal.MaterialExpressionTextureCoordinate), cloth, "UV")
    b.join(b.number("Fray", 0.0), cloth, "Fray")
    dye = b.node(unreal.MaterialExpressionComponentMask, r=True, g=True, b=True, a=False)
    b.join(cloth, dye)
    whole = b.node(unreal.MaterialExpressionComponentMask, r=False, g=False, b=False, a=True)
    b.join(cloth, whole)
    b.out(dye, Property.MP_BASE_COLOR)
    b.out(whole, Property.MP_OPACITY_MASK)
    # Thin cloth: sun on the far side glows through.
    b.out(b.times(dye, b.number("Glow", .55)), Property.MP_SUBSURFACE_COLOR)
    b.out(b.number("Roughness", .62), Property.MP_ROUGHNESS)
    b.done()


# --- Meshes and moves ---------------------------------------------------------------

def fbx(kind, skeleton=None):
    options = unreal.FbxImportUI()
    options.set_editor_property("automated_import_should_detect_type", False)
    options.set_editor_property("mesh_type_to_import", kind)
    options.set_editor_property("import_materials", False)
    options.set_editor_property("import_textures", False)
    if skeleton:
        options.set_editor_property("skeleton", skeleton)
    return options


def bring_meshes(materials):
    skeleton, beside = None, []
    # The body first: it makes the skeleton that clothes and hair share. The pants have their own.
    for part in ("Body", "Clothes", "Hair", "Pants"):
        options = fbx(unreal.FBXImportType.FBXIT_SKELETAL_MESH, None if part == "Pants" else skeleton)
        options.set_editor_property("import_mesh", True)
        options.set_editor_property("import_as_skeletal", True)
        options.set_editor_property("import_animations", False)
        options.set_editor_property("create_physics_asset", part == "Body")
        data = options.get_editor_property("skeletal_mesh_import_data")
        data.set_editor_property("import_morph_targets", True)
        data.set_editor_property("normal_import_method", unreal.FBXNormalImportMethod.FBXNIM_IMPORT_NORMALS)
        data.set_editor_property("vertex_color_import_option", unreal.VertexColorImportOption.REPLACE)
        mesh = bring(ART / "Meshes" / f"SK_Flyer_{part}.fbx", "Meshes", options, unreal.FbxFactory())
        skeleton = skeleton or mesh.get_editor_property("skeleton")
        slots = mesh.get_editor_property("materials")
        dressed = []
        for slot in slots:
            name = str(slot.get_editor_property("material_slot_name")).replace("M_Flyer_", "")
            if name not in materials:
                raise RuntimeError(f"No material for slot {name} of {part}")
            slot.set_editor_property("material_interface", materials[name])
            dressed.append(slot)
        mesh.set_editor_property("materials", dressed)
        library.save_loaded_asset(mesh)
        # The import makes these beside the mesh, and saves neither.
        for name in ("skeleton", "physics_asset"):
            asset = mesh.get_editor_property(name)
            if asset and asset not in beside:
                beside.append(asset)
            elif not asset and name == "skeleton":
                raise RuntimeError(f"{part} came without a skeleton")
    return skeleton, beside


def bring_moves(skeleton):
    for source in sorted((ART / "Animations").glob("*.fbx")):
        options = fbx(unreal.FBXImportType.FBXIT_ANIMATION, skeleton)
        options.set_editor_property("import_mesh", False)
        options.set_editor_property("import_animations", True)
        data = options.get_editor_property("anim_sequence_import_data")
        data.set_editor_property("animation_length", unreal.FBXAnimationLengthImportType.FBXALIT_EXPORTED_TIME)
        # A length that is not a whole number of frames would stop the import.
        data.set_editor_property("custom_sample_rate", 30)
        data.set_editor_property("snap_to_closest_frame_boundary", True)
        bring(source, "Animations", options, unreal.FbxFactory())


def clear():
    """Importing over an asset can open a window that stops the script, so every run starts clean."""
    if "-run=" in unreal.SystemLibrary.get_command_line():
        # Nothing of his is loaded yet. Deleting by way of Unreal would load it all first, and what is broken might stop it.
        folder = ART.parent / "Content" / "Flyer"
        if folder.is_dir():
            shutil.rmtree(folder)
    elif library.does_directory_exist(ROOT):
        library.delete_directory(ROOT)  # its answer is also False when only the empty folder stayed
        left = library.list_assets(ROOT)
        if left:
            raise RuntimeError(f"Could not remove the old {left[0]} and {len(left) - 1} more. Close the game and try again")


def run():
    if not (ART / "Meshes").is_dir():
        raise RuntimeError(f"The flyer's files are missing. Unzip flyer-art.zip into {ART}")
    clear()
    with unreal.ScopedSlowTask(4, "Earth Zoomies: bringing in the flyer") as progress:
        progress.make_dialog(False)
        progress.enter_progress_frame(1, "Textures")
        textures = bring_textures()
        progress.enter_progress_frame(1, "Materials")
        materials = make_materials(textures)
        progress.enter_progress_frame(1, "Body, clothes and hair")
        skeleton, beside = bring_meshes(materials)
        progress.enter_progress_frame(1, "Moves")
        bring_moves(skeleton)
        # Last, because clothes, hair and moves can all add to the skeleton.
        for asset in beside:
            keep(asset)
    unreal.log("Earth Zoomies: the flyer is in")
