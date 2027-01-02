"""Models that were made before, and whose file only got another wrapping, needn't be made again: writes <file>.was beside the new file, which ZoomiesShowcaseMaker.cpp reads.

usage: was.py <old.zsm> <new.zsm> [names that stay, or the beginnings of names]     the old file is of the format ZSM2 or ZSM3; whoever calls this knows that the models are the same
"""
import struct
import sys
import zlib


def records(file):
    """name -> first eight bytes, in hexadecimal"""
    data = open(file, "rb").read()
    count = struct.unpack_from("<I", data, 4)[0]
    places = struct.unpack_from(f"<{count}Q", data, 8)
    out = {}
    for start in places:
        begin = data[start + 8:start + 400]
        if data[:4] == b"ZSM2":  # there the whole model is deflated, its name too
            begin = zlib.decompressobj().decompress(begin, 200)
        size = struct.unpack_from("<i", begin)[0]
        out[begin[4:3 + size].decode("ascii")] = data[start:start + 8].hex()
    return out


if __name__ == "__main__":
    old, new, stay = records(sys.argv[1]), records(sys.argv[2]), tuple(sys.argv[3:])
    lines = [f"{code} {old[name]}" for name, code in new.items() if name in old and old[name] != code and name.startswith(stay or "")]
    open(sys.argv[2].rsplit(".", 1)[0] + ".was", "w").write("\n".join(lines) + "\n")
    print(len(lines), "of", len(new), "stay as they were made")
