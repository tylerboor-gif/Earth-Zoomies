"""Runs each plugin's setup script: Plugins/<Name>/Content/Python/<name>_setup.py.

A setup script makes the assets that only the editor can make (materials, imported models).
It has a number VERSION and a function run(). It runs once per computer, and again whenever
VERSION changes. run() must cope with assets it made before, and raise if it fails.

By hand, in the editor's Python console:  import zoomies_runner; zoomies_runner.run_all(force=True)
"""
import importlib.util
import json
import traceback
from pathlib import Path

import unreal

PROJECT = Path(unreal.Paths.convert_relative_path_to_full(unreal.Paths.project_dir()))
RECORD = PROJECT / "Saved" / "ZoomiesSetup.json"


def scripts():
    return sorted((PROJECT / "Plugins").glob("Zoomies*/Content/Python/*_setup.py"))


def _record():
    try:
        return json.loads(RECORD.read_text())
    except (OSError, ValueError):
        return {}


def run_all(force=False):
    """Returns the names of the scripts that failed."""
    done, failed = _record(), []
    for path in scripts():
        name = path.stem
        try:
            spec = importlib.util.spec_from_file_location(name, path)
            module = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(module)
            if not force and done.get(name) == module.VERSION:
                continue
            unreal.log(f"Earth Zoomies: running {name}, version {module.VERSION}")
            module.run()
        except Exception:
            failed.append(name)
            unreal.log_error(f"Earth Zoomies: {name} failed\n{traceback.format_exc()}")
            continue
        done[name] = module.VERSION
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
