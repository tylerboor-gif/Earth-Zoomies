import { blur, clamp, smooth } from './recipe.js'

// Without a photograph from an aircraft, one pixel of the satellite picture is as wide as a street, and drawn large
// a town turns into blotches. The map knows where its parks, streets and buildings lie. They give the ground its
// shape here, and the satellite only its tint.

/** Lawns as a photograph from the sky shows them, as sRGB, for a place whose satellite colour is about `seen`. */
export function lawnOf([r, g, b]) {
  // A dry country has yellow lawns, a wet one green ones. Neither is as dark as a wood nor as orange as a roof.
  const dry = clamp((r - g + 14) / 30, 0, 1)
  const light = clamp((r * .3 + g * .59 + b * .11) / 105, .82, 1.18)
  return [(96 + dry * 32) * light, 121 * light, (62 + dry * 16) * light]
}

/** The grey of streets, yards and squares, with a little of the place's own colour. */
export function pavingOf([r, g, b]) {
  const light = r * .3 + g * .59 + b * .11, grey = clamp(light, 104, 146)
  const tint = part => grey + clamp(part - light, -40, 40) * .22
  return [tint(r) + 3, tint(g), tint(b) - 4]
}

/** Ripe or ploughed fields. Drawn large, the satellite's yellow and brown turn to orange. */
export function fieldOf([r, g, b]) {
  const light = r * .3 + g * .59 + b * .11, warm = r - b, keep = warm > 26 ? (26 + (warm - 26) * .4) / warm : 1
  return [r, g, b].map(part => light + (part - light) * keep)
}

/**
 * Redraws the towns in a square of the satellite picture. photo: RGBA bytes, `cells` wide. cover and kinds: the
 * map's sheets, `wide` pixels wide. Open country keeps the picture as it is.
 */
export function shapeTowns(photo, { cover, kinds, roofs }, cells, wide) {
  const BLOCK = 16, blocks = cells / BLOCK, count = blocks * blocks
  const sums = Array.from({ length: 3 }, () => new Float32Array(count)), built = new Float32Array(count)
  const at = i => Math.min(wide - 1, Math.floor((i + .5) * wide / cells))
  for (let y = 0; y < cells; y += 2) {
    for (let x = 0; x < cells; x += 2) {
      const cell = (y * cells + x) * 4, block = Math.floor(y / BLOCK) * blocks + Math.floor(x / BLOCK)
      for (let k = 0; k < 3; k++) sums[k][block] += photo[cell + k] / 64
      const spot = (at(y) * wide + at(x)) * 4
      built[block] += Math.max(kinds[spot + 1], roofs[spot]) / 255 / 64
    }
  }
  const [red, green, blue] = sums.map(sum => blur(sum, blocks, 2)), near = blur(built, blocks, 1)
  const read = (sheet, x, y) => {
    const u = clamp(x / BLOCK - .5, 0, blocks - 1.001), v = clamp(y / BLOCK - .5, 0, blocks - 1.001)
    const i = Math.floor(v) * blocks + Math.floor(u), fx = u % 1, fy = v % 1
    return (sheet[i] * (1 - fx) + sheet[i + 1] * fx) * (1 - fy) + (sheet[i + blocks] * (1 - fx) + sheet[i + blocks + 1] * fx) * fy
  }
  for (let y = 0; y < cells; y++) {
    for (let x = 0; x < cells; x++) {
      const town = smooth(.10, .34, read(near, x, y))
      const cell = (y * cells + x) * 4, spot = (at(y) * wide + at(x)) * 4
      if (kinds[spot + 2] > 127) fieldOf([photo[cell], photo[cell + 1], photo[cell + 2]]).forEach((part, k) => { photo[cell + k] = part })
      if (town < .02) continue
      const broad = [read(red, x, y), read(green, x, y), read(blue, x, y)]
      const lawn = lawnOf(broad), paving = pavingOf(broad)
      const homely = 1 - smooth(.45, .75, kinds[spot + 1] / 255)
      const wood = kinds[spot] / 255, roof = roofs[spot] / 255
      // A garden suburb is half lawn. The satellite says where.
      const leafy = clamp((photo[cell + 1] - (photo[cell] * .6 + photo[cell + 2] * .4)) / 14, 0, 1)
      const grass = Math.max(cover[spot + 2] / 224, wood, leafy * homely * .8) * (1 - roof)
      const light = (photo[cell] - broad[0]) * .3 + (photo[cell + 1] - broad[1]) * .59 + (photo[cell + 2] - broad[2]) * .11
      const lift = clamp(light, -34, 34) * mixOf(.35, .15, grass) + roof * 10
      for (let k = 0; k < 3; k++) {
        const plot = mixOf(paving[k], lawn[k] * (1 - wood * .28), grass) + lift
        photo[cell + k] = mixOf(photo[cell + k], plot, town * (1 - cover[spot] / 255) * .92)
      }
    }
  }
  return photo
}

const mixOf = (a, b, share) => a + (b - a) * share
