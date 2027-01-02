"""Runs each plugin's setup script: Plugins/<Name>/Content/Python/<name>_setup.py.

A setup script makes the assets that only the editor can make (materials, imported models).
It has a number VERSION and a function run(). It runs once per computer, and again whenever
VERSION or the files in its plugin's Art folder change. run() must cope with assets it made before, and raise if it fails.
If it returns a number, that much is left for the next time, and it runs then again.

By hand, in the editor's Python console:  import zoomies_runner; zoomies_runner.run_all(force=True)
"""
import importlib.util
import json
import os
import time
import traceback
import zlib
from pathlib import Path

import unreal

PROJECT = Path(unreal.Paths.convert_relative_path_to_full(unreal.Paths.project_dir()))
RECORD = PROJECT / "Saved" / "ZoomiesSetup.json"
TIMES = PROJECT / "Saved" / "Logs" / "times.txt"


def took(what, began):
    """One line in the report (start.sh) on how long a step took. began comes from time.monotonic()."""
    try:
        TIMES.parent.mkdir(parents=True, exist_ok=True)
        with TIMES.open("a") as file:
            file.write(f"   {what}: {time.monotonic() - began:.0f} s\n")
    except OSError:
        pass


def scripts():
    return sorted((PROJECT / "Plugins").glob("Zoomies*/Content/Python/*_setup.py"))


def _record():
    try:
        return json.loads(RECORD.read_text())
    except (OSError, ValueError):
        return {}


def compile_material(material):
    """Compiles a material that a setup script has finished, and logs what is wrong with it. Unreal's own
    recompile_material raises where it can't draw, after it has done all that saving needs, and only returns the errors."""
    name = material.get_name()
    try:
        errors = unreal.MaterialEditingLibrary.recompile_material(material)
    except RuntimeError as problem:
        unreal.log_warning(f"Earth Zoomies: {name} was not compiled: {problem}")
        return
    for error in errors or ():
        unreal.log_error(f"Earth Zoomies: {name} is broken: {error}")
    if not errors:
        unreal.log(f"Earth Zoomies: {name} compiled")


def _state(path, module):
    art = path.parents[2] / "Art"
    files = sorted((str(file.relative_to(art)), file.stat().st_size) for file in art.rglob("*") if file.is_file())
    return f"{module.VERSION}-{zlib.crc32(repr(files).encode()):08x}"


def _on_disk(package):
    plugin, _, rest = package[1:].partition("/")
    return any((PROJECT / "Plugins" / plugin / "Content" / f"{rest}.{kind}").is_file() for kind in ("uasset", "umap"))


def unsaved(plugin):
    """What the next start of Unreal would not find: an import can make assets on the side and save none of them.
    Saves what it can, and returns the names of the rest."""
    library, lost = unreal.EditorAssetLibrary, set()
    if not library.does_directory_exist(f"/{plugin}"):
        return []
    registry = unreal.AssetRegistryHelpers.get_asset_registry()
    registry.scan_paths_synchronous([f"/{plugin}"], force_rescan=True)  # or it still tells of the files from before
    for path in library.list_assets(f"/{plugin}", recursive=True, include_folder=False):
        package = str(path).split(".")[0]
        if not _on_disk(package):
            asset = library.load_asset(package)  # nothing, if it is only a memory of a file that a script has removed
            if asset and not (library.save_loaded_asset(asset, False) and _on_disk(package)):
                lost.add(package)
            continue
        for other in registry.get_dependencies(package, unreal.AssetRegistryDependencyOptions()) or ():
            if str(other).startswith("/Zoomies") and not _on_disk(str(other)):
                lost.add(f"{other} (needed by {package.rsplit('/', 1)[-1]})")
    return sorted(lost)


def _whole(name, plugin):
    try:
        lost = unsaved(plugin)
    except Exception:  # the check itself must not stop a game that is fine
        unreal.log_warning(f"Earth Zoomies: could not check what {name} made\n{traceback.format_exc()}")
        return True
    if lost:
        unreal.log_error(f"Earth Zoomies: not on the disk after {name}: " + ", ".join(lost))
    return not lost


def run_all(force=False):
    """Returns the names of the scripts that failed."""
    done, failed = _record(), []
    skip = os.environ.get("ZOOMIES_SKIP", "").split()  # from start.sh: Unreal itself stopped in these
    for path in scripts():
        name = path.stem
        if name in skip:
            failed.append(name)
            continue
        try:
            spec = importlib.util.spec_from_file_location(name, path)
            module = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(module)
            state = _state(path, module)
            plugin = path.parents[2].name
            if not force and done.get(name) == state and _whole(name, plugin):
                continue
            unreal.log(f"Earth Zoomies: running {name}, version {module.VERSION}")
            began = time.monotonic()
            try:
                left = module.run()
            finally:
                took(name, began)
            if not _whole(name, plugin):
                failed.append(name)
                continue
            if left:
                continue
        except Exception:
            failed.append(name)
            unreal.log_error(f"Earth Zoomies: {name} failed\n{traceback.format_exc()}")
            continue
        done[name] = state
        RECORD.parent.mkdir(parents=True, exist_ok=True)
        RECORD.write_text(json.dumps(done, indent=1))
    return failed


def run_when_ready():
    """Waits until the editor knows which assets exist, then runs what is due."""
    # Unreal also comes past here when it only plays the game, and when start.sh has it make the assets without a window.
    if not unreal.is_editor() or "-run=" in unreal.SystemLibrary.get_command_line():
        return
    assets = unreal.AssetRegistryHelpers.get_asset_registry()
    handle = None

    def tick(_seconds):
        if assets.is_loading_assets():
            return
        unreal.unregister_slate_post_tick_callback(handle)
        failed = run_all()
        if failed:
            unreal.EditorDialog.show_message(
                "Earth Zoomies", "These could not be made: " + ", ".join(failed) + ".\nThe Output Log says why.", unreal.AppMsgType.OK)

    handle = unreal.register_slate_post_tick_callback(tick)
