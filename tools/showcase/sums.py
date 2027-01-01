"""Notes for the setup script which models are made already: <name>.sum beside each .uasset. Only for models that were really made from these files.

usage: sums.py <file.zsm> <folder of its .uasset files> <number of the maker, see MakeModels>
"""
import struct
import sys
from pathlib import Path

from zsm import Models

models, folder, noted = Models(sys.argv[1]), Path(sys.argv[2]), 0
for index, model in enumerate(models):
    if (folder / f"{model['name']}.uasset").exists():
        size, check = struct.unpack("<II", models.bytes[models.places[index]:models.places[index] + 8].tobytes())
        (folder / f"{model['name']}.sum").write_text(f"{sys.argv[3]}-{size:08x}{check:08x}")
        noted += 1
print(len(models), "models,", noted, "noted")
