# Parked cars

Both sources are under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), so their credits in the game must stay. The cars have been changed: scaled to the length of real cars, simplified, relit and packed.

- Eight cars are the parked vehicles of the [CARLA simulator](https://carla.org) 0.9.15. They follow real models and some carry their makers' badges. Take the badges off before the game is ever sold.
- The pickup, minivan, wagon, hatchback and off-roader: This work is based on "Generic passenger car pack" (https://sketchfab.com/3d-models/generic-passenger-car-pack-20f9af9b8a404d5cb022ac6fe87f21f5) by Comrade1280 (https://sketchfab.com/comrade1280) licensed under CC-BY-4.0 (http://creativecommons.org/licenses/by/4.0/). Their paint is taken out of the pictures, so that each car can have its own colour.

1. CARLA's files are in its image on Docker Hub, `carlasim/carla:0.9.15`. Download its largest layer (8.5 GB) and unpack `home/carla/CarlaUE4/Content/Carla/Static/Car` and `Static/GenericMaterials`.
2. `dotnet run --project tools/cars/extract -- <folder with CarlaUE4> <extracted> ParkedVehicles/` writes meshes and pictures.
3. Download the pack from Sketchfab as glTF and unpack it to `<extracted>/pack`.
4. `npm install --no-save meshoptimizer`, `pip install trimesh embreex pillow numpy`.
5. `python tools/cars/bake.py <extracted> public/world/cars <name>` for each car in `CARS` and `PACKED`, then once without a name. This also writes `src/cars/catalog.js`.
