"""Packs the finely built land for the download: pack_land.py <folder with Shared and p_...> <file.tar.xz>

Each model in a .zsm file is packed by itself, so that the game can fetch one house. All of them together pack a third smaller.
So here each model is only stored, still in the form that the game reads, and xz goes over everything. start.sh unpacks it on the Mac.
"""
import io, os, struct, subprocess, sys, tarfile, zlib

land, file = sys.argv[1:]


class Stored(io.RawIOBase):
    """A .zsm file whose models are stored instead of squeezed, made while it is read. What is in it: tools/showcase/zsm.py"""

    def __init__(self, source):
        self.source, self.left, self.size = open(source, "rb"), b"", 0
        magic, count = struct.unpack("<II", self.source.read(8))
        if magic != 0x324D535A:
            raise ValueError(f"{source} is not a packed file of models")
        places = [*struct.unpack(f"<{count}Q", self.source.read(8 * count)), os.path.getsize(source)]
        self.models, new = list(zip(places, places[1:])), []
        self.size = 8 + 8 * count
        for at, end in self.models:
            new.append(self.size)
            self.source.seek(at)
            self.size += 8 + len(zlib.compress(bytes(struct.unpack("<I", self.source.read(4))[0]), 0))
        self.left = struct.pack(f"<II{count}Q", magic, count, *new)

    def read(self, most):
        while len(self.left) < most and self.models:
            at, end = self.models.pop(0)
            self.source.seek(at)
            head, plain = self.source.read(8), zlib.decompress(self.source.read(end - at - 8))
            if struct.pack("<II", len(plain), zlib.crc32(plain)) != head:
                raise ValueError("a model is broken")
            self.left += head + zlib.compress(plain, 0)
        some, self.left = self.left[:most], self.left[most:]
        return some


names = sorted((os.path.relpath(os.path.join(folder, name), land) for folder, _, names in os.walk(land) for name in names if name.endswith((".zsm", ".bin"))), key=lambda name: (os.path.basename(name), name))
with open(file, "wb") as out:
    squeeze = subprocess.Popen(["xz", "-T0", "-c", "--lzma2=preset=6e,dict=64MiB"], stdin=subprocess.PIPE, stdout=out)
    with tarfile.open(fileobj=squeeze.stdin, mode="w|", format=tarfile.USTAR_FORMAT) as tar:
        for name in names:
            one = tarfile.TarInfo(name)
            path = os.path.join(land, name)
            one.mtime, one.mode = int(os.path.getmtime(path)), 0o644
            content = Stored(path) if name.endswith(".zsm") else open(path, "rb")
            one.size = content.size if name.endswith(".zsm") else os.path.getsize(path)
            tar.addfile(one, content)
    squeeze.stdin.close()
    if squeeze.wait():
        raise SystemExit("xz failed")
