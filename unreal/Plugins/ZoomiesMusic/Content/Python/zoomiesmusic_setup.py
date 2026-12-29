"""Imports the soundtrack. Run by ZoomiesCore; see zoomies_runner.py."""
import subprocess
import tempfile
from pathlib import Path

import unreal

VERSION = 1
MUSIC = "/ZoomiesMusic/Music"
UNPACK = Path("/usr/bin/afconvert")  # part of macOS


def unpacked(file, folder):
    """The same recording as a WAV. Epic lists MP3 as importable but says nothing about the Mac, and WAV is always safe."""
    if not UNPACK.exists():
        return file
    wave = Path(folder) / f"{file.stem}.wav"
    subprocess.run([str(UNPACK), "-f", "WAVE", "-d", "LEI16", str(file), str(wave)], check=True)
    return wave


def bring(file):
    task = unreal.AssetImportTask()
    for key, value in dict(filename=str(file), destination_path=MUSIC, destination_name=file.stem,
                           automated=True, replace_existing=True, save=False).items():
        task.set_editor_property(key, value)
    unreal.AssetToolsHelpers.get_asset_tools().import_asset_tasks([task])

    path = f"{MUSIC}/{file.stem}"
    sound = unreal.load_asset(path)
    if sound is None:
        raise RuntimeError(f"{file.name} was not imported")
    for key, value in dict(
        looping=False,
        # Streamed from the disk. Its first seconds come with the asset, so that it starts on time.
        loading_behavior=unreal.SoundWaveLoadingBehavior.PRIME_ON_LOAD,
        # Never dropped, neither for being quiet nor because a building is falling down.
        virtualization_mode=unreal.VirtualizationMode.PLAY_WHEN_SILENT,
        priority=100.0,
    ).items():
        sound.set_editor_property(key, value)
    if not unreal.EditorAssetLibrary.save_asset(path, only_if_is_dirty=False):
        raise RuntimeError(f"could not save {path}")


def run():
    folder = Path(__file__).resolve().parents[2] / "Resources" / "Music"
    files = sorted(folder.glob("*.mp3"))
    if not files:
        raise RuntimeError(f"no music in {folder}")
    failed = []
    with tempfile.TemporaryDirectory() as scratch:
        for file in files:
            # One bad track must not silence the others.
            try:
                bring(unpacked(file, scratch))
            except Exception as error:
                failed.append(f"{file.name}: {error}")
    if failed:
        raise RuntimeError("\n".join(failed))
