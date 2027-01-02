"""Turns a whole package into an update: make_update.py <folder of the new package> <older package.zip>...

Leaves only the files that differ from any of the older packages, so that the download is small and the Mac builds only what changed.
The first older package has to be whole, and the update goes on top of that one. The others may be updates to it themselves: then it goes on top of
each of them as well. The finely built land may be missing in the new package: then the land of the first older one stays as it is.
Writes files.txt, the size and path of every file that the whole package has. start.sh checks with it that the rest is there.
"""
import os, sys, tarfile, zipfile, zlib

new, older = sys.argv[1], sys.argv[2:]
LAND = "Plugins/ZoomiesShowcase/Content/Place/"
ALWAYS = {"package.txt", "start.sh", "app.applescript", "icon.icns", "READ ME.txt"}  # and small files that Unreal may have written anew:


def always(path):
    return path in ALWAYS or path.startswith("Config/") or path.endswith((".uproject", ".uplugin"))


def crc(path):
    if os.path.islink(path):
        return zlib.crc32(os.readlink(path).encode())
    value = 0
    with open(path, "rb") as file:
        while block := file.read(1 << 20):
            value = zlib.crc32(block, value)
    return value


def inside(path):
    """What a package has: path, size and sum."""
    with zipfile.ZipFile(path) as pack:
        return {one.filename.split("/", 1)[1]: (one.file_size, one.CRC) for one in pack.infolist() if not one.is_dir()}


packs = [inside(path) for path in older]
if "files.txt" in packs[0]:
    raise SystemExit(f"{older[0]} is an update itself")
number = open(os.path.join(new, "package.txt")).read().split()[2]
mine = {os.path.relpath(os.path.join(folder, name), new): os.path.join(folder, name) for folder, _, names in os.walk(new) for name in names}
whole = {path: os.lstat(full).st_size for path, full in mine.items()}


def there(path, full):
    """Whether a Mac has this file already, whichever of the older packages it has. What an update doesn't name it has left as it was."""
    same = (whole[path], crc(full))
    return packs[0].get(path) == same and all(pack.get(path, same if "files.txt" in pack else None) == same for pack in packs[1:])


links = {path for path, full in mine.items() if os.path.islink(full)}
if not any(path.startswith(LAND) for path in mine):
    whole.update({path: size for path, (size, _) in packs[0].items() if path.startswith(LAND) and not path.endswith("land.tar.xz")})
    with zipfile.ZipFile(older[0]) as pack:
        land = next(name for name in pack.namelist() if name.endswith(LAND + "land.tar.xz"))
        with pack.open(land) as packed, tarfile.open(fileobj=packed, mode="r|xz") as tar:
            whole.update({LAND + one.name: one.size for one in tar if one.isfile()})
kept = 0
for path, full in mine.items():
    if not always(path) and there(path, full):
        os.remove(full)
        kept += 1
for folder, _, _ in os.walk(new, topdown=False):
    if not os.listdir(folder):
        os.rmdir(folder)
with open(os.path.join(new, "files.txt"), "w") as file:
    first = open(os.path.join(new, "package.txt")).read().strip()
    base = zipfile.ZipFile(older[0])
    needs = next(base.read(name).decode().split()[2] for name in base.namelist() if name.endswith("/package.txt") and name.count("/") == 1)
    file.write(f"update to {needs}\n")
    file.writelines(f"{whole[path]} {path}\n" for path in sorted(whole) if path not in links and not always(path))
print(f"An update to number {needs}: {len(mine) - kept} files new or changed, {kept} the same as before, {len(whole) - len(mine)} of the land stay")
