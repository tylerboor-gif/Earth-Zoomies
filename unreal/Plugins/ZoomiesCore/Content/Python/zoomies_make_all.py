"""Makes every asset without opening the editor. start.sh runs it:

UnrealEditor <project> -run=pythonscript -script=<this file>
"""
import unreal
import zoomies_runner

unreal.AssetRegistryHelpers.get_asset_registry().search_all_assets(True)
failed = zoomies_runner.run_all()
# Shaders and what light needs of each model are still being worked out, and Unreal drops them when it leaves.
unreal.ZoomiesMaking.finish_all()
# start.sh looks for this line.
unreal.log("Earth Zoomies: not made: " + (" ".join(failed) or "nothing"))
