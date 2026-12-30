"""Builds the seven wonders: pictures, materials, shapes, and for each wonder a level with everything in its place.

Run by zoomies_runner (see ZoomiesCore). The files are too large for Git: they come in Plugins/ZoomiesWonders/Art,
made by tools/unreal (see the README beside this plugin). Wonders without files there are left out.
"""
import importlib
import json
import sys
from pathlib import Path

import unreal
import zoomies_runner

HERE = Path(__file__).resolve().parent
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))
import wonder_places  # noqa: E402

VERSION = 1
ROOT = "/ZoomiesWonders"
ART = HERE.parents[1] / "Art"
WONDERS = ("giza", "pharos", "olympia", "mausoleum", "babylon", "rhodes", "artemis")
# Where a visitor starts, and what they look at: metres, x east, y up, z south.
START = {
    "giza": ((-420, 60, 520), (0, 60, 0)), "pharos": ((262, 50, -131), (0, 70, 0)), "olympia": ((262, 40, 6), (0, 15, 0)), "mausoleum": ((-150, 92, 262), (0, 30, 0)),
    "babylon": ((0, 45, 230), (0, 30, 0)), "rhodes": ((40, 50, -190), (0, 40, 20)), "artemis": ((-274, 30, 122), (0, 12, 0)),
}
NIGHT = {"mausoleum"}
# Water that the game draws by formula: name in the files, and its colour.
WATER = {"Sea": (.0048, .060, .110), "The Nile": (.020, .045, .040), "Marsh water": (.010, .028, .022)}

edit = unreal.MaterialEditingLibrary
library = unreal.EditorAssetLibrary
tools = unreal.AssetToolsHelpers.get_asset_tools()
Sampler = unreal.MaterialSamplerType
Property = unreal.MaterialProperty
Usage = unreal.MaterialUsage
Out = unreal.CustomMaterialOutputType


def tell(thing, **values):
    """Sets what this version of Unreal knows, and says what it doesn't."""
    for name, value in values.items():
        try:
            thing.set_editor_property(name, value)
        except Exception as problem:
            unreal.log_warning(f"Earth Zoomies: {thing.get_class().get_name()}.{name} was not set: {problem}")


def bring(source, folder, name, options=None):
    task = unreal.AssetImportTask()
    for key, value in dict(filename=str(source), destination_path=folder, destination_name=name, automated=True, replace_existing=True, save=False).items():
        task.set_editor_property(key, value)
    if options:
        task.set_editor_property("options", options)
    tools.import_asset_tasks([task])


# --- Pictures -------------------------------------------------------------------

def picture(source, folder, kind):
    name = source.stem if source.stem.startswith("T_") else f"T_{source.stem}"
    path = f"{folder}/{name}"
    if not library.does_asset_exist(path):
        bring(source, folder, name)
        made = unreal.load_asset(path)
        if not made:
            raise RuntimeError(f"{source.name} did not import")
        compression = unreal.TextureCompressionSettings
        made.set_editor_property("srgb", kind in ("color", "glow"))
        made.set_editor_property("compression_settings", {"normal": compression.TC_NORMALMAP, "rough": compression.TC_MASKS}.get(kind, compression.TC_DEFAULT))
        if kind == "normal":
            made.set_editor_property("flip_green_channel", True)      # the files have green pointing up
        library.save_loaded_asset(made)
    return unreal.load_asset(path)


# --- Materials --------------------------------------------------------------------
# Every number has an f: a double stops the Mac's shader compiler.

NOISE = """
struct Cloth
{
    float Hash(float2 P) { float3 Q = frac(float3(P.x, P.y, P.x) * 0.1031f); Q += dot(Q, Q.yzx + 33.33f); return frac((Q.x + Q.y) * Q.z); }
    float Noise(float2 P)
    {
        float2 I = floor(P), F = frac(P); F = F * F * (3.0f - 2.0f * F);
        return lerp(lerp(Hash(I), Hash(I + float2(1.0f, 0.0f)), F.x), lerp(Hash(I + float2(0.0f, 1.0f)), Hash(I + float2(1.0f, 1.0f)), F.x), F.y);
    }
    float Cloud(float2 P) { return Noise(P) * 0.5f + Noise(P * 2.03f + 7.1f) * 0.27f + Noise(P * 4.1f + 3.7f) * 0.15f + Noise(P * 8.3f) * 0.08f; }
} N;
"""
# Corner: the colour painted on the shape. The importer stores it as sRGB, so it is turned back into light first.
# Second: openness to the light, and the share of verdigris on bronze.
SURFACE = NOISE + """
float3 Painted = lerp(float3(1.0f, 1.0f, 1.0f), pow(max(Corner, 0.0001f), CornerGamma), HasCorner);
float3 Colour = Map.rgb * Paint.rgb * Painted * Tone;
float2 At = UV * Tile;
float Wide = N.Cloud(At * 0.055f), Fine = N.Cloud(At * 0.9f + 13.0f);
Colour *= 1.0f + Macro * (Wide - 0.5f) * 1.4f + Macro * (Fine - 0.5f) * 0.4f;
float Flat = smoothstep(0.55f, 0.95f, Facing.z);
Colour = lerp(Colour, DustColour.rgb * (0.7f + 0.6f * Fine), saturate(Dust * Flat * (0.5f + Wide)));
float Damp = Moss * smoothstep(0.52f, 0.72f, N.Cloud(At * 0.21f + 40.0f)) * (0.4f + 0.6f * Flat);
Colour = lerp(Colour, float3(0.085f, 0.105f, 0.030f) * (0.6f + 0.8f * Fine), saturate(Damp));
float Green = saturate(Second.y) * Bronze;
Rough = saturate(lerp(RoughMap * RoughBase, 0.86f, Green));
Metal = MetalBase * (1.0f - 0.92f * Green);
Open = lerp(1.0f, saturate(Second.x), Shade);
Normal = normalize(float3(Slope.xy * Steep, max(Slope.z, 0.05f)));
return saturate(Colour);
"""
WAVES = NOISE + """
float2 At = UV * Size.xy;
float2 Lean = float2(0.0f, 0.0f);
float Long = 38.0f, High = 1.0f;
for (int I = 0; I < 6; I++)
{
    float Turn = 0.7f + float(I) * 1.13f;
    float2 Way = float2(cos(Turn), sin(Turn));
    float2 P = At / Long + Way * Time * (0.16f + 0.05f * float(I));
    float E = 0.08f, Here = N.Noise(P);
    // Waves smaller than a pixel would only shimmer.
    float Clear = 1.0f - smoothstep(0.3f, 1.0f, length(fwidth(At)) / Long * 2.0f);
    Lean += float2(N.Noise(P + float2(E, 0.0f)) - Here, N.Noise(P + float2(0.0f, E)) - Here) / E * High * Clear;
    Long *= 0.52f; High *= 0.72f;
}
Normal = normalize(float3(-Lean * Chop, 1.0f));
return Deep.rgb * (0.85f + 0.3f * N.Cloud(At * 0.01f));
"""
FLAME = NOISE + """
float2 P = float2(UV.x * 2.0f - 1.0f, 1.0f - UV.y);
P.x += (N.Noise(float2(P.y * 2.4f - Time * 1.7f, 3.0f)) - 0.5f) * 0.55f * P.y;
float Wide = 0.62f * sqrt(saturate(P.y * 7.0f)) * pow(saturate(1.0f - P.y), 0.75f);
float Lick = N.Cloud(float2(P.x * 2.6f, P.y * 2.2f - Time * 2.3f));
float Body = saturate((Wide - abs(P.x)) / 0.22f + (Lick - 0.62f) * 2.4f * saturate(P.y * 2.0f));
Body *= saturate((1.0f - P.y) * 5.0f) * saturate((1.0f - abs(P.x)) * 6.0f);
return lerp(float3(1.0f, 0.16f, 0.015f), float3(1.0f, 0.62f, 0.20f), Body * Body) * Body * Body * Glow;
"""


class Graph:
    """A short way to write a material."""

    def __init__(self, name, **settings):
        path = f"{ROOT}/Materials/{name}"
        if library.does_asset_exist(path):
            library.delete_asset(path)
        self.material = tools.create_asset(name, f"{ROOT}/Materials", unreal.Material, unreal.MaterialFactoryNew())
        if not self.material:
            raise RuntimeError(f"{name} could not be made")
        for key, value in settings.items():
            self.material.set_editor_property(key, value)
        for usage in (Usage.MATUSAGE_INSTANCED_STATIC_MESHES, Usage.MATUSAGE_NANITE):
            edit.set_base_material_usage(self.material, usage)
        self.row = 0

    def node(self, kind, **settings):
        self.row += 1
        made = edit.create_material_expression(self.material, kind, -900 - 260 * (self.row % 3), 130 * self.row - 900)
        for key, value in settings.items():
            made.set_editor_property(key, value)
        return made

    def number(self, name, value):
        return self.node(unreal.MaterialExpressionScalarParameter, parameter_name=name, default_value=value)

    def color(self, name, *rgb):
        return self.node(unreal.MaterialExpressionVectorParameter, parameter_name=name, default_value=unreal.LinearColor(*rgb, 1))

    def map(self, name, texture, kind):
        return self.node(unreal.MaterialExpressionTextureSampleParameter2D, parameter_name=name, texture=texture, sampler_type=kind)

    def custom(self, code, inputs, kind=Out.CMOT_FLOAT3, **more):
        pins, outs = [], []
        for name in inputs:
            pin = unreal.CustomInput()
            pin.set_editor_property("input_name", name)
            pins.append(pin)
        for name, what in more.items():
            out = unreal.CustomOutput()
            out.set_editor_property("output_name", name)
            out.set_editor_property("output_type", what)
            outs.append(out)
        made = self.node(unreal.MaterialExpressionCustom, code=code, output_type=kind, inputs=pins, additional_outputs=outs)
        for name, source in inputs.items():
            one, output = source if isinstance(source, tuple) else (source, "")
            if not edit.connect_material_expressions(one, output, made, name):
                raise RuntimeError(f"{self.material.get_name()}: {name} could not be connected")
        return made

    def out(self, source, into, output=""):
        # The first output of a custom node is called "return" in some versions.
        if not edit.connect_material_property(source, output, into) and not (output == "" and edit.connect_material_property(source, "return", into)):
            raise RuntimeError(f"{self.material.get_name()}: {into} could not be connected")

    def done(self):
        zoomies_runner.compile_material(self.material)
        library.save_loaded_asset(self.material)
        return self.material


def surface(name, plain, leaf=False, **settings):
    g = Graph(name, **settings)
    uv = g.node(unreal.MaterialExpressionTextureCoordinate)
    second = g.node(unreal.MaterialExpressionTextureCoordinate, coordinate_index=1)
    color = g.map("ColorMap", plain["color"], Sampler.SAMPLERTYPE_COLOR)
    slope = g.map("NormalMap", plain["normal"], Sampler.SAMPLERTYPE_NORMAL)
    rough = g.map("RoughMap", plain["rough"], Sampler.SAMPLERTYPE_MASKS)
    glow = g.map("GlowMap", plain["color"], Sampler.SAMPLERTYPE_COLOR)
    inputs = {
        "UV": uv, "Second": second, "Map": (color, "RGB"), "Slope": (slope, "RGB"), "RoughMap": (rough, "G"),
        "Corner": g.node(unreal.MaterialExpressionVertexColor), "Facing": g.node(unreal.MaterialExpressionVertexNormalWS),
        "Tone": g.node(unreal.MaterialExpressionPerInstanceCustomData3Vector, data_index=0, const_default_value=unreal.LinearColor(1, 1, 1, 1)),
        "Paint": g.color("Paint", 1, 1, 1), "DustColour": g.color("DustColour", .6, .45, .25),
    }
    for key, value in dict(HasCorner=0, CornerGamma=2.2, Tile=2, Macro=0, Dust=0, Moss=0, RoughBase=1, MetalBase=0, Steep=1, Bronze=0, Shade=0).items():
        inputs[key] = g.number(key, float(value))
    drawn = g.custom(SURFACE, inputs, Rough=Out.CMOT_FLOAT1, Metal=Out.CMOT_FLOAT1, Open=Out.CMOT_FLOAT1, Normal=Out.CMOT_FLOAT3)
    g.out(drawn, Property.MP_BASE_COLOR)
    for output, into in (("Rough", Property.MP_ROUGHNESS), ("Metal", Property.MP_METALLIC), ("Open", Property.MP_AMBIENT_OCCLUSION), ("Normal", Property.MP_NORMAL)):
        g.out(drawn, into, output)
    if leaf:                                                                  # sun on the far side shines through
        g.out(g.custom("return Colour * Tint.rgb;", {"Colour": drawn, "Tint": g.color("Through", .55, .60, .25)}), Property.MP_SUBSURFACE_COLOR)
    else:
        g.out(g.custom("return Map * Glow.rgb;", {"Map": (glow, "RGB"), "Glow": g.color("Glow", 0, 0, 0)}), Property.MP_EMISSIVE_COLOR)
    mode = settings.get("blend_mode")
    if mode == unreal.BlendMode.BLEND_MASKED:
        g.out(color, Property.MP_OPACITY_MASK, "A")
    elif mode == unreal.BlendMode.BLEND_TRANSLUCENT:
        g.out(g.custom("return A * Share;", {"A": (color, "A"), "Share": g.number("Share", 1.0)}, Out.CMOT_FLOAT1), Property.MP_OPACITY)
    return g.done()


def make_masters():
    plain = {k: picture(HERE.parent / "Plain" / f"T_Plain_{n}.png", f"{ROOT}/Materials", k) for k, n in (("color", "White"), ("rough", "Mask"), ("normal", "Flat"))}
    masked = dict(blend_mode=unreal.BlendMode.BLEND_MASKED, two_sided=True)
    made = {
        "solid": surface("M_Wonder", plain), "both": surface("M_WonderBothSides", plain, two_sided=True),
        "cut": surface("M_WonderCut", plain, opacity_mask_clip_value=.45, **masked),
        "leaf": surface("M_WonderLeaf", plain, True, opacity_mask_clip_value=.42, shading_model=unreal.MaterialShadingModel.MSM_TWO_SIDED_FOLIAGE, **masked),
        "clear": surface("M_WonderClear", plain, two_sided=True, blend_mode=unreal.BlendMode.BLEND_TRANSLUCENT),
    }
    g = Graph("M_WonderWater")
    drawn = g.custom(WAVES, {"UV": g.node(unreal.MaterialExpressionTextureCoordinate), "Time": g.node(unreal.MaterialExpressionTime), "Size": g.color("Size", 1, 1, 0), "Deep": g.color("Deep", .005, .06, .11), "Chop": g.number("Chop", .10)}, Normal=Out.CMOT_FLOAT3)
    g.out(drawn, Property.MP_BASE_COLOR)
    g.out(drawn, Property.MP_NORMAL, "Normal")
    g.out(g.number("Roughness", .06), Property.MP_ROUGHNESS)
    made["water"] = g.done()
    g = Graph("M_WonderFlame", two_sided=True, blend_mode=unreal.BlendMode.BLEND_ADDITIVE, shading_model=unreal.MaterialShadingModel.MSM_UNLIT)
    g.out(g.custom(FLAME, {"UV": g.node(unreal.MaterialExpressionTextureCoordinate), "Time": g.node(unreal.MaterialExpressionTime), "Glow": g.number("Glow", 45.0)}), Property.MP_EMISSIVE_COLOR)
    made["flame"] = g.done()
    made["fire"] = bring_meshes(HERE.parent / "Plain" / "flame.gltf", f"{ROOT}/Materials/Flame").get("SM_Flame")
    if not made["fire"]:
        raise RuntimeError("the flame's shape did not import")
    return made


def instance(parent, folder, name, numbers=(), colors=(), maps=()):
    made = tools.create_asset(name, folder, unreal.MaterialInstanceConstant, unreal.MaterialInstanceConstantFactoryNew())
    if not made:
        raise RuntimeError(f"{name} could not be made")
    edit.set_material_instance_parent(made, parent)
    for key, value in dict(numbers).items():
        edit.set_material_instance_scalar_parameter_value(made, key, float(value))
    for key, value in dict(colors).items():
        edit.set_material_instance_vector_parameter_value(made, key, unreal.LinearColor(*value[:3], 1))
    for key, value in dict(maps).items():
        edit.set_material_instance_texture_parameter_value(made, key, value)
    edit.update_material_instance(made)
    return made


def dress(wonder, book, masters):
    """A material for each of the wonder's own, as two: with and without colour painted on the shape."""
    source, folder, made = ART / wonder, f"{ROOT}/{wonder.title()}", {}
    wanted = {(p["material"], p["tinted"]) for p in book["parts"]}
    for title, painted in sorted(wanted):
        m = book["materials"][title]
        name = title.replace("M_", "MI_", 1) + ("_Painted" if painted else "")
        if m["water"]:
            made[title, painted] = instance(masters["water"], f"{folder}/Materials", name, colors={"Deep": m["color"], "Size": (3, 3, 0)}, numbers={"Chop": .05})
            continue
        maps = {}
        for kind, key in (("color", "ColorMap"), ("normal", "NormalMap"), ("rough", "RoughMap"), ("glow", "GlowMap")):
            uri = m["maps"][kind]
            if uri:
                shared = uri.startswith("stone/")
                maps[key] = picture((ART if shared else source) / uri, f"{ROOT}/Stone" if shared else f"{folder}/Pictures", kind)
        numbers = {"HasCorner": painted, "RoughBase": m["rough"], "MetalBase": m["metal"], "Steep": m["slope"], "Bronze": m["bronze"] and painted, "Shade": m["shade"] and painted, "Share": m["color"][3]}
        colors = {"Paint": m["color"], "Glow": m["glow"]}
        stone = m["stone"]
        if stone:
            numbers.update(Tile=stone["tile"], Macro=stone["macro"], Dust=stone["dust"], Moss=stone["moss"])
            colors["DustColour"] = stone["dustColor"]
        kind = "leaf" if m["leaf"] else {"MASK": "cut", "BLEND": "clear"}.get(m["mode"], "both" if m["sides"] == 2 else "solid")
        if kind == "leaf":
            del colors["Glow"]
        if kind != "clear":
            del numbers["Share"]
        made[title, painted] = instance(masters[kind], f"{folder}/Materials", name, numbers, colors, maps)
    return made


# --- Shapes ----------------------------------------------------------------------

def bring_meshes(source, folder):
    """All shapes of a glTF file as static meshes, by name, without its materials."""
    pipeline = unreal.InterchangeGenericAssetsPipeline()
    tell(pipeline, use_source_name_for_asset=False, asset_type_sub_folders=False, scene_name_sub_folder=False)
    tell(pipeline.get_editor_property("mesh_pipeline"), import_static_meshes=True, import_skeletal_meshes=False, combine_static_meshes=False, build_nanite=True, generate_lightmap_u_vs=False, collision=False, import_collision=False)
    tell(pipeline.get_editor_property("common_meshes_properties"), recompute_normals=False, recompute_tangents=True, use_mikk_t_space=True, use_full_precision_u_vs=True, vertex_color_import_option=unreal.InterchangeVertexColorImportOption.IVCIO_REPLACE)
    looks = pipeline.get_editor_property("material_pipeline")
    tell(looks, import_materials=False)
    tell(looks.get_editor_property("texture_pipeline"), import_textures=False)
    stack = unreal.InterchangePipelineStackOverride()
    if hasattr(stack, "add_pipeline"):
        stack.add_pipeline(pipeline)
    else:
        stack.set_editor_property("override_pipelines", [pipeline])
    bring(source, folder, "", stack)

    found = {}
    for path in library.list_assets(folder, recursive=True):
        asset = unreal.load_asset(path)
        if isinstance(asset, unreal.StaticMesh):
            found[asset.get_name()] = asset
    return found


def bring_shapes(wonder, book, materials):
    found = bring_meshes(ART / wonder / f"{wonder}-shapes.gltf", f"{ROOT}/{wonder.title()}/Shapes")
    missing = [p["name"] for p in book["parts"] if p["name"] not in found]
    if missing:
        raise RuntimeError(f"{wonder}: {len(missing)} of {len(book['parts'])} shapes did not import, such as {missing[:3]}")
    for part in book["parts"]:
        mesh, look = found[part["name"]], book["materials"][part["material"]]
        mesh.set_material(0, materials[part["material"], part["tinted"]])
        nanite = mesh.get_editor_property("nanite_settings")
        clear = look["mode"] == "BLEND"                                         # Nanite can't draw what one sees through
        tell(nanite, enabled=not clear, **({"shape_preservation": unreal.NaniteShapePreservation.PRESERVE_AREA} if look["leaf"] else {}))
        mesh.set_editor_property("nanite_settings", nanite)
        body = mesh.get_editor_property("body_setup")
        if body and not look["leaf"]:
            body.set_editor_property("collision_trace_flag", unreal.CollisionTraceFlag.CTF_USE_COMPLEX_AS_SIMPLE)
        library.save_loaded_asset(mesh)
    return found


# --- The level --------------------------------------------------------------------

def vector(p):
    return unreal.Vector(*wonder_places.point(p))


def spot(row):
    at, turn, size, tint = wonder_places.place(row)
    return unreal.Transform(location=unreal.Vector(*at), rotation=unreal.Quat(*turn).rotator(), scale=unreal.Vector(*size)), tint


def build(wonder, book, shapes, masters):
    levels, actors = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem), unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
    path = f"{ROOT}/Maps/{wonder.title()}"
    if library.does_asset_exist(path):
        library.delete_asset(path)
    if not levels.new_level(path):
        raise RuntimeError(f"{path} could not be made")

    def put(kind, at=(0, 0, 0), pitch=0.0, yaw=0.0):
        made = actors.spawn_actor_from_class(kind, vector(at), unreal.Rotator(roll=0.0, pitch=pitch, yaw=yaw))
        if not made:
            raise RuntimeError(f"{kind} could not be placed")
        return made

    monument = put(unreal.ZoomiesWonder)
    monument.set_actor_label(wonder.title())
    for part in book["parts"]:
        spots = [spot(row) for row in part["places"]]
        tints = [unreal.LinearColor(*(tint or (1, 1, 1)), 1) for _, tint in spots] if any(tint for _, tint in spots) else []
        solid = not book["materials"][part["material"]]["leaf"]
        if not monument.add_part(part["name"], shapes[part["name"]], [t for t, _ in spots], tints, solid):
            raise RuntimeError(f"{part['name']} could not be placed")

    folder, plane = f"{ROOT}/{wonder.title()}/Materials", unreal.load_asset("/Engine/BasicShapes/Plane")
    # Water: a flat sheet, one metre across before it is stretched.
    for index, e in enumerate(e for e in book["effects"] if e["name"] in WATER and e["box"]):
        low, high = e["box"]
        width, depth = high[0] - low[0], high[2] - low[2]
        look = instance(masters["water"], folder, f"MI_{wonder.title()}_Water{index}", colors={"Deep": WATER[e["name"]], "Size": (width, depth, 0)})
        sheet = put(unreal.StaticMeshActor, ((low[0] + high[0]) / 2, low[1], (low[2] + high[2]) / 2))
        sheet.set_actor_label(e["name"])
        sheet.set_actor_scale3d(unreal.Vector(width, depth, 1))
        body = sheet.get_editor_property("static_mesh_component")
        body.set_static_mesh(plane)
        body.set_material(0, look)
        sheet.set_editor_property("tags", ["ZoomiesWater", "Water"])

    # Fires: a flame of three crossed sheets, and a light each.
    flames = [e["values"] for e in book["effects"] if "uFoot" in e["values"] and "uSize" in e["values"]]
    if flames:
        look, sheets = instance(masters["flame"], folder, f"MI_{wonder.title()}_Flame"), []
        for foot, (wide, tall) in ((v["uFoot"], v["uSize"]) for v in flames):
            x, y, z = foot
            sheets.append(unreal.Transform(location=vector(foot), rotation=unreal.Rotator(roll=0.0, pitch=0.0, yaw=x * 37.0 % 60.0), scale=unreal.Vector(wide * 2, wide * 2, tall)))
            lamp = put(unreal.PointLight, (x, y + tall * .45, z)).get_editor_property("point_light_component")
            tell(lamp, intensity_units=unreal.LightUnits.CANDELAS, intensity=6.0 * wide * tall, attenuation_radius=600.0 * (tall ** .5) + 1200.0, source_radius=wide * 40.0, light_color=unreal.Color(r=255, g=150, b=66, a=255), cast_shadows=tall > 4, mobility=unreal.ComponentMobility.MOVABLE)
        fires = monument.add_part("Flames", masters["fire"], sheets, [], False)
        fires.set_material(0, look)
        fires.set_editor_property("cast_shadow", False)

    light(wonder, book, put)
    at, to = START[wonder]
    pitch, yaw = wonder_places.aim(at, to)
    put(unreal.PlayerStart, at, 0.0, yaw)
    # Play in this level alone flies a plain camera, without the Earth.
    unreal.get_editor_subsystem(unreal.UnrealEditorSubsystem).get_editor_world().get_world_settings().set_editor_property("default_game_mode", unreal.GameModeBase)
    levels.save_current_level()


def light(wonder, book, put):
    night, fog = wonder in NIGHT, book["fog"] or {"color": [.5, .55, .6], "density": .0005}
    for l in book["lights"]:
        if l["type"] == "DirectionalLight":
            pitch, yaw = wonder_places.aim(l["at"], l["target"])
            sun = put(unreal.DirectionalLight, (0, 100, 0), pitch, yaw).get_editor_property("directional_light_component")
            r, g, b = (int(255 * min(1, max(0, v)) ** (1 / 2.2)) for v in l["color"])
            tell(sun, intensity=l["intensity"] * (.12 if night else 1.6), light_color=unreal.Color(r=r, g=g, b=b, a=255), atmosphere_sun_light=not night, light_source_angle=.6, mobility=unreal.ComponentMobility.MOVABLE)
        elif l["type"] == "PointLight":
            lamp = put(unreal.PointLight, l["at"]).get_editor_property("point_light_component")
            r, g, b = (int(255 * min(1, max(0, v)) ** (1 / 2.2)) for v in l["color"])
            tell(lamp, intensity_units=unreal.LightUnits.CANDELAS, intensity=l["intensity"] * 4, attenuation_radius=l.get("distance", 50) * 100, light_color=unreal.Color(r=r, g=g, b=b, a=255), mobility=unreal.ComponentMobility.MOVABLE)
    if not night:
        put(unreal.SkyAtmosphere)
    sky = put(unreal.SkyLight).get_editor_property("light_component")
    tell(sky, mobility=unreal.ComponentMobility.MOVABLE, real_time_capture=not night, intensity=.25 if night else 1.0)
    if night:
        tell(sky, light_color=unreal.Color(r=90, g=120, b=190, a=255))
    haze = put(unreal.ExponentialHeightFog).get_editor_property("component")
    tell(haze, fog_density=fog["density"] * 12, fog_height_falloff=.06, fog_inscattering_luminance=unreal.LinearColor(*(v * (.04 if night else .25) for v in fog["color"]), 1), enable_volumetric_fog=True)
    finish = put(unreal.PostProcessVolume)
    finish.set_editor_property("unbound", True)
    settings = finish.get_editor_property("settings")
    tell(settings, override_auto_exposure_bias=True, auto_exposure_bias=-2.0 if night else .3, override_bloom_intensity=True, bloom_intensity=.6)
    finish.set_editor_property("settings", settings)


def run():
    importlib.reload(wonder_places)
    ready = [w for w in WONDERS if (ART / w / f"{w}.json").is_file()]
    if not ready:
        raise RuntimeError(f"The wonders' files are missing. Unzip them into {ART}")
    levels = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem)
    levels.load_level("/Engine/Maps/Entry")                                      # so that no level to be replaced is open
    for old in ("Materials", *(w.title() for w in ready)):                         # Stone stays: it is the same for all
        if library.does_directory_exist(f"{ROOT}/{old}"):
            library.delete_directory(f"{ROOT}/{old}")
    masters = make_masters()
    with unreal.ScopedSlowTask(len(ready) * 3, "Earth Zoomies: building the wonders") as progress:
        progress.make_dialog(False)
        for wonder in ready:
            book = json.loads((ART / wonder / f"{wonder}.json").read_text())
            progress.enter_progress_frame(1, f"{wonder.title()}: materials")
            materials = dress(wonder, book, masters)
            progress.enter_progress_frame(1, f"{wonder.title()}: {len(book['parts'])} shapes")
            shapes = bring_shapes(wonder, book, materials)
            progress.enter_progress_frame(1, f"{wonder.title()}: putting everything in its place")
            build(wonder, book, shapes, masters)
            library.save_directory(f"{ROOT}/{wonder.title()}")
            unreal.log(f"Earth Zoomies: {wonder} is in, as {ROOT}/Maps/{wonder.title()}")
            unreal.SystemLibrary.collect_garbage()
    levels.load_level("/Engine/Maps/Entry")
