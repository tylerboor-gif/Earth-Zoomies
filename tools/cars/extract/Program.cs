using CUE4Parse.FileProvider; using CUE4Parse.UE4.Versions; using CUE4Parse.UE4.Assets.Exports.StaticMesh; using CUE4Parse.UE4.Assets.Exports.Texture; using CUE4Parse.UE4.Assets.Exports.Material; using CUE4Parse_Conversion.Meshes; using CUE4Parse_Conversion.Textures; using CUE4Parse.UE4.Assets.Exports; using Newtonsoft.Json;
// extract <folder that holds CarlaUE4/Content> <where to write> <part of an asset path>...
var root = args[0]; var outDir = args[1]; Directory.CreateDirectory(outDir);
var p = new DefaultFileProvider(root, SearchOption.AllDirectories, new VersionContainer(EGame.GAME_UE4_26), StringComparer.OrdinalIgnoreCase);
p.Initialize(); p.Mount();
Console.WriteLine(p.Files.Count + " files; " + p.Files.Keys.First());
foreach (var want in args.Skip(2)) {
  foreach (var key in p.Files.Keys.Where(k => k.Contains(want, StringComparison.OrdinalIgnoreCase) && k.EndsWith(".uasset")).ToList()) {
    try {
      foreach (var e in p.LoadPackage(key).GetExports()) {
        if (e is UStaticMesh m) {
          if (!m.TryConvert(out var c)) { Console.WriteLine("no " + key); continue; }
          for (int l = 0; l < c.LODs.Count; l++) { var lod = c.LODs[l]; if (lod.SkipLod) continue;
            var secs = lod.Sections.Value.Select(s => new { mat = s.Material?.Name.Text ?? s.MaterialName, first = s.FirstIndex, faces = s.NumFaces }).ToList();
            var idx = lod.Indices.Value; using var w = new BinaryWriter(File.Create($"{outDir}/{m.Name}.{l}.bin"));
            foreach (var v in lod.Verts) { w.Write((float)v.Position.X); w.Write((float)v.Position.Y); w.Write((float)v.Position.Z); w.Write((float)v.Normal.X); w.Write((float)v.Normal.Y); w.Write((float)v.Normal.Z); w.Write(v.UV.U); w.Write(v.UV.V); }
            for (int i = 0; i < idx.Length; i++) w.Write((uint)idx[i]);
            File.WriteAllText($"{outDir}/{m.Name}.{l}.json", JsonConvert.SerializeObject(new { verts = lod.Verts.Length, indices = idx.Length, uvs = lod.NumTexCoords, sections = secs }));
            Console.WriteLine($"{m.Name} lod{l} v{lod.Verts.Length} t{idx.Length/3} " + string.Join(", ", secs.Select(s => s.mat + ":" + s.faces)));
          }
        } else if (e is UTexture2D t) { var d = t.Decode(); if (d == null) { Console.WriteLine("tex? " + key); continue; } File.WriteAllBytes($"{outDir}/{t.Name}.png", d.Encode(ETextureFormat.Png, false, out _)); Console.WriteLine($"tex {t.Name} {d.Width}"); }
        else if (e is UMaterialInstanceConstant mi) File.WriteAllText($"{outDir}/{mi.Name}.mat.json", JsonConvert.SerializeObject(mi, Formatting.Indented));
      }
    } catch (Exception x) { Console.WriteLine(key + " " + x.GetType().Name + " " + x.Message.Split('\n')[0]); }
  }
}
