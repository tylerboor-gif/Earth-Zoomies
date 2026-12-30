"""Turns an export of export_wonder.mjs into what the Unreal plugin ZoomiesWonders reads.

usage: python pack_wonder.py <export folder> <Art folder> <wonder> [...]
Writes Art/<wonder>/<wonder>-shapes.gltf + .bin (every shape once, unplaced, no materials), Art/<wonder>/textures/,
Art/<wonder>/<wonder>.json (materials as in the glTF, places, lights, effects) and Art/stone/. Units stay those of glTF:
metres, y up, x east, z south. The setup script turns them into Unreal's.
"""
import json
import shutil
import sys
from pathlib import Path


def pack(source, target, wonder):
    folder, out = source / wonder, target / wonder
    shutil.rmtree(out, ignore_errors=True)
    out.mkdir(parents=True)
    gltf, book = json.loads((folder / f"{wonder}.gltf").read_text()), json.loads((folder / f"{wonder}.json").read_text())
    views, accessors, meshes, size = [], [], [], 0
    with open(folder / f"{wonder}.bin", "rb") as old, open(out / f"{wonder}-shapes.bin", "wb") as new:
        moved = {}

        def take(index):
            nonlocal size
            if index not in moved:
                a = dict(gltf["accessors"][index])
                view = dict(gltf["bufferViews"][a["bufferView"]])
                old.seek(view["byteOffset"])
                new.write(old.read(view["byteLength"]))
                view["byteOffset"], a["bufferView"] = size, len(views)
                size += view["byteLength"]
                views.append(view)
                moved[index] = len(accessors)
                accessors.append(a)
            return moved[index]

        for mesh in gltf["meshes"]:
            shapes = [{"attributes": {k: take(v) for k, v in p["attributes"].items()}, "indices": take(p["indices"]), "mode": p.get("mode", 4)} for p in mesh["primitives"]]
            meshes.append({"name": mesh["name"], "primitives": shapes})
    shapes = {
        "asset": gltf["asset"], "scene": 0, "scenes": [{"nodes": list(range(len(meshes)))}],
        "nodes": [{"name": m["name"], "mesh": i} for i, m in enumerate(meshes)], "meshes": meshes,
        "accessors": accessors, "bufferViews": views, "buffers": [{"uri": f"{wonder}-shapes.bin", "byteLength": size}],
    }
    (out / f"{wonder}-shapes.gltf").write_text(json.dumps(shapes, separators=(",", ":")))

    # materials, with the pictures by name instead of by number
    pictures = set()

    def picture(slot):
        if not slot:
            return None
        uri = gltf["images"][gltf["textures"][slot["index"]]["source"]]["uri"]
        pictures.add(uri)
        return uri.replace("../", "")

    materials = {}
    for m in gltf["materials"]:
        pbr, more = m.get("pbrMetallicRoughness", {}), book["materials"].get(m["name"], {})
        materials[m["name"]] = {
            "color": pbr.get("baseColorFactor", [1, 1, 1, 1]), "metal": pbr.get("metallicFactor", 1), "rough": pbr.get("roughnessFactor", 1),
            "maps": {"color": picture(pbr.get("baseColorTexture")), "rough": picture(pbr.get("metallicRoughnessTexture")), "normal": picture(m.get("normalTexture")), "glow": picture(m.get("emissiveTexture"))},
            "slope": m.get("normalTexture", {}).get("scale", 1), "glow": [v * more.get("emissiveIntensity", 1) for v in more.get("emissive", [0, 0, 0])],
            "mode": m.get("alphaMode", "OPAQUE"), "cut": m.get("alphaCutoff", .5), "sides": 2 if m.get("doubleSided") else 1,
            "leaf": more.get("shader", "").startswith("foliage") or m["name"].endswith("TreeLeaves"), "bronze": "bronze" in more, "patina": "PATINA" in more.get("stone", {}).get("flags", []),
            "shade": "bronze" in more or "VERTEX_AO" in more.get("stone", {}).get("flags", []), "water": more.get("water", False),
            "stone": {k: more["stone"][k] for k in ("tile", "macro", "dust", "dustColor", "moss")} if "stone" in more else None,
        }
    for uri in sorted(pictures):
        to = target / uri[3:] if uri.startswith("../") else out / uri
        to.parent.mkdir(parents=True, exist_ok=True)
        if not (uri.startswith("../") and to.exists() and to.stat().st_mtime >= (folder / uri).stat().st_mtime):
            shutil.copy(folder / uri, to)
    colored = {m["name"]: "COLOR_0" in m["primitives"][0]["attributes"] for m in gltf["meshes"]}
    parts = [{"name": p["name"], "material": p["material"], "triangles": p["triangles"], "tinted": colored[p["name"]], "places": p["places"]} for p in book["parts"]]
    missing = {p["name"] for p in parts} ^ set(colored) | {p["material"] for p in parts} - set(materials)
    if missing:
        raise SystemExit(f"{wonder}: shapes and places don't match: {sorted(missing)[:5]}")
    (out / f"{wonder}.json").write_text(json.dumps({"wonder": wonder, "materials": materials, "parts": parts, "lights": book["lights"], "effects": book["effects"], "fog": book.get("fog")}, separators=(",", ":")))
    print(f"{wonder}: {len(parts)} shapes, {sum(len(p['places']) for p in parts)} places, {len(materials)} materials, {len(pictures)} pictures, {sum(f.stat().st_size for f in out.rglob('*') if f.is_file()) / 1e6:.0f} MB")


for name in sys.argv[3:]:
    pack(Path(sys.argv[1]), Path(sys.argv[2]), name)
