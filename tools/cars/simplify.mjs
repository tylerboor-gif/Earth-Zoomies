// Called by bake.py: fewer triangles for each mesh in a folder, with the seams between its pictures left alone.
import fs from 'node:fs'
import { MeshoptSimplifier } from 'meshoptimizer'

const [folder, count] = process.argv.slice(2)
await MeshoptSimplifier.ready
const read = (name, Kind) => { const b = fs.readFileSync(`${folder}/${name}`); return new Kind(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)) }
for (let k = 0; k < Number(count); k++) {
  const [corners, triangles, target] = read(`${k}.head`, Uint32Array), all = read(`${k}.corners`, Float32Array), faces = read(`${k}.faces`, Uint32Array)
  let found = faces
  if (triangles > target) {
    const places = new Float32Array(corners * 3), others = new Float32Array(corners * 5)
    for (let i = 0; i < corners; i++) {
      places.set(all.subarray(i * 8, i * 8 + 3), i * 3)
      others.set(all.subarray(i * 8 + 3, i * 8 + 8), i * 5)
    }
    const rough = target < 1500, weights = rough ? [.15, .15, .15, 0, 0] : [.5, .5, .5, .4, .4]
    found = MeshoptSimplifier.simplifyWithAttributes(faces, places, 3, others, 5, weights, null, target * 3, 1, rough ? ['Permissive', 'Prune'] : ['Prune'])[0]
    if (found.length > target * 3.6) found = MeshoptSimplifier.simplifyWithAttributes(faces, places, 3, others, 5, weights, null, target * 3, 1, ['Permissive', 'Prune'])[0]
    if (rough && found.length > target * 6) found = MeshoptSimplifier.simplifySloppy(faces, places, 3, null, target * 3, 1)[0]
  }
  fs.writeFileSync(`${folder}/${k}.out`, new Uint8Array(found.buffer, found.byteOffset, found.byteLength))
}
