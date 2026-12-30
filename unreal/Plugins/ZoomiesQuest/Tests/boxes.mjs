// The walls of the Hanging Gardens as the browser game knows them: x0 x1, south0 south1, bottom top. For quest_test.cpp.
import fs from 'fs'
import path from 'path'
import { fileURLToPath, pathToFileURL } from 'url'
const wonders = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../src/wonders')
const { Solids } = await import(pathToFileURL(path.join(wonders, 'solids.js')))
let all
const near = Solids.prototype.near
Solids.prototype.near = function (x, z) { const found = near.call(this, x, z); all = this.list; return found }
const { gardenFloor } = await import(pathToFileURL(path.join(wonders, 'babylon-layout.js')))
gardenFloor(0, 0)
fs.writeSync(1, all.map(b => [b.x - b.halfX, b.x + b.halfX, b.z - b.halfZ, b.z + b.halfZ, b.bottom, b.top].map(v => v.toFixed(2)).join(' ')).join('\n') + '\n')
