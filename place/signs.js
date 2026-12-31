// Shop signs: boards, awnings and their lettering. The browser game paints each tile's names into a picture. Here every letter is a small face of its
// own that looks into one sheet of letters, made once by letters/make.py.
import LETTERS from './letters/letters.json' with { type: 'json' }

// As src/city/sign-atlas.js has them: pixels of a row and of a letter, the width of its picture, extra room between letters, capitals only.
const ROW = 28, LETTER = 20, ACROSS = 4096, STYLE = [{}, {}, { capitals: true, big: 1.1 }, { capitals: true, big: .9, apart: 2.4 }, { big: 1.05 }]
const PLAIN = 0, INKED = 1, STRIPED = 2, FRONT = .006
const east = new Map([...LETTERS.eastern.letters].map((letter, i) => [letter, i]))
const { size: SHEET, high: HIGH } = LETTERS

/** Where a letter stands in the sheet: its middle, its top, how tall its cell is, and how far it takes the line, for a letter this many pixels tall. */
function glyph(letter, face, tall) {
  const table = LETTERS.faces[face], found = table.letters[letter] ?? table.letters[letter.normalize('NFD')[0]]
  if (found) return { x: found[0], y: found[1], scale: tall / table.size, ahead: found[2] * tall / table.size, cell: table.tall }
  if (/\s/.test(letter)) return { ahead: table.space * tall / table.size }
  const { size, cell, top } = LETTERS.eastern, at = east.get(letter), row = Math.floor(SHEET / cell)
  if (at !== undefined) return { x: (at % row + .5) * cell, y: top + Math.floor(at / row) * cell, scale: tall / size, ahead: tall, cell }
}

/** The letters of a name in pixels of the browser's picture: the corners of each, and what they show of the sheet. Nothing if too many are unknown. */
function written({ text, face, vertical, x, y, width }) {
  const { capitals, big = 1, apart = 0 } = STYLE[face], letters = [...capitals ? text.toLocaleUpperCase('en') : text], tall = LETTER * big, found = letters.map(letter => glyph(letter, face, tall))
  if (found.filter(Boolean).length < letters.length * .85) return []
  const middle = y + ROW / 2, made = []
  const put = (one, centre, ahead, squeeze, turned) => {
    if (one?.x === undefined) return
    // No taller than the row, and no wider than its own step, or neighbours would flicker.
    const half = Math.min(ROW / 2, one.cell * one.scale / 2), wide = ahead / 2, u = wide / one.scale / squeeze, v = half / one.scale, cy = one.y + one.cell / 2
    const uv = [[one.x - u, cy + v], [one.x + u, cy + v], [one.x + u, cy - v], [one.x - u, cy - v]].map(([p, q]) => [p / SHEET, q / HIGH])
    // Upright names lie on their side in the picture, and read from its right to its left once it hangs.
    made.push({ at: turned ? [[centre + half, middle + wide], [centre + half, middle - wide], [centre - half, middle - wide], [centre - half, middle + wide]] : [[centre - wide, middle + half], [centre + wide, middle + half], [centre + wide, middle - half], [centre - wide, middle - half]], uv })
  }
  if (vertical) {
    const step = (width - 6) / letters.length
    found.forEach((one, i) => one && put(one, x + 3 + (i + .5) * step, Math.min(one.ahead * 1.05, ROW), 1, true))
    return made
  }
  const natural = found.reduce((sum, one) => sum + (one?.ahead ?? 0) + apart, 0), squeeze = Math.min(1, (width - 6) / natural)
  let at = x + width / 2 - natural * squeeze / 2
  for (const one of found) {
    const ahead = ((one?.ahead ?? 0) + apart) * squeeze
    put(one, at + ahead / 2, ahead, squeeze)
    at += ahead
  }
  return made
}

/** One face of a sign. names: the browser's picture as a map from the start of a name to its cell. */
export function drawSign(skin, { corners, flag, family, colour, n }, names) {
  const points = corners.map(({ p }) => p), uvs = corners.map(({ u, v }) => [u, v])
  skin.face('Sign', points, n, uvs, colour, flag === STRIPED ? STRIPED : PLAIN, [family, 0])
  const cell = flag === INKED && corners.length === 4 && names?.get(corners[0].width)
  if (!cell) return
  const [a, b, , d] = corners, p = [b.u - a.u, b.v - a.v], q = [d.u - a.u, d.v - a.v], area = p[0] * q[1] - p[1] * q[0]
  if (Math.abs(area) < 1e-6) return
  const place = ([u, v]) => {
    const x = u - a.u, y = v - a.v, s = (x * q[1] - y * q[0]) / area, t = (p[0] * y - p[1] * x) / area
    return [0, 1, 2].map(i => a.p[i] + (b.p[i] - a.p[i]) * s + (d.p[i] - a.p[i]) * t + n[i] * FRONT)
  }
  for (const { at, uv } of written(cell)) skin.face('Sign', at.map(place), n, uv, colour, INKED, [family, 0])
}

export const namesOf = signs => signs?.cells && new Map(signs.cells.map(cell => [cell.x + cell.y / ROW * ACROSS, cell]))
