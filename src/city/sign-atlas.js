// The lettering of a street tile: every name once, in rows of one coverage picture.
export const ATLAS_WIDTH = 2048
const ATLAS_HEIGHT = 2048
export const ROW = 28
const LETTER = 20
const GAP = 4
const LONGEST = 300
const EASTERN = '"Hiragino Sans", "Noto Sans CJK JP", "Noto Sans JP", "Yu Gothic", "Microsoft YaHei", "Apple SD Gothic Neo"'
// Families that Macs, Windows and Linux each have a member of. Then how wide a letter is, for guesses without a canvas.
const FACES = [
  { font: `700 ${LETTER}px "Helvetica Neue", Arial, ${EASTERN}, sans-serif`, wide: .58 },
  { font: `700 ${LETTER}px Georgia, "Times New Roman", "Hiragino Mincho ProN", "Noto Serif CJK JP", ${EASTERN}, serif`, wide: .56 },
  { font: `800 ${LETTER + 2}px "Avenir Next Condensed", "Arial Narrow", "Roboto Condensed", Impact, ${EASTERN}, sans-serif`, wide: .50, capitals: true },
  { font: `500 ${LETTER - 2}px "Gill Sans", Futura, "Segoe UI", Verdana, ${EASTERN}, sans-serif`, wide: .62, capitals: true, apart: 2.4 },
  { font: `italic 700 ${LETTER + 1}px Palatino, "Book Antiqua", Georgia, ${EASTERN}, serif`, wide: .52 },
]
export const FACE_COUNT = FACES.length

export const isEastern = text => /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(text)

/** A drawing context for measuring and drawing, or undefined where there is no canvas. */
export function sheet(width, height) {
  if (typeof OffscreenCanvas === 'undefined') return undefined
  return new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true }) ?? undefined
}

/** Hands out a place in the picture for each different name. */
export class SignAtlas {
  constructor() {
    // Changing the font of a canvas is slow, so each face measures on its own.
    this.rulers = FACES.map(({ font }) => {
      const ruler = sheet(1, 1)
      if (ruler) ruler.font = font
      return ruler
    })
    this.cells = new Map()
    this.x = GAP
    this.y = 0
  }

  /** Where this name stands: { x, y, width } in pixels, or undefined once the picture is full. */
  place(text, face, vertical = false) {
    const style = FACES[face]
    if (style.capitals) text = text.toLocaleUpperCase('en')
    const key = `${face}${vertical ? '|' : '-'}${text}`
    const known = this.cells.get(key)
    if (known) return known
    let natural
    if (vertical) natural = [...text].length * (LETTER + (isEastern(text) ? 1 : -1)) + 10
    else if (this.rulers[face]) natural = this.rulers[face].measureText(text).width + (style.apart ?? 0) * text.length + 10
    else natural = [...text].reduce((sum, letter) => sum + (isEastern(letter) ? 1 : style.wide) * LETTER + (style.apart ?? 0), 10)
    const width = Math.ceil(Math.min(LONGEST, natural))
    if (this.x + width + GAP > ATLAS_WIDTH) {
      // A shorter name may still fit on the last row.
      if (this.y + ROW * 2 > ATLAS_HEIGHT) return undefined
      this.x = GAP
      this.y += ROW
    }
    const cell = { text, face, vertical, x: this.x, y: this.y, width }
    this.x += width + GAP
    this.cells.set(key, cell)
    return cell
  }

  get height() {
    return Math.ceil((this.y + ROW) / 64) * 64
  }
}

export function drawLettering(context, cells) {
  context.fillStyle = '#fff'
  context.textBaseline = 'middle'
  context.textAlign = 'center'
  for (const { text, face, vertical, x, y, width } of cells) {
    const { font, apart = 0 } = FACES[face]
    context.font = font
    if (vertical) {
      const letters = [...text], step = (width - 6) / letters.length
      letters.forEach((letter, i) => {
        context.setTransform(0, -1, 1, 0, x + 3 + (i + .5) * step, y + ROW / 2)
        // The long vowel mark stands upright in a column.
        if (letter === 'ー') context.rotate(Math.PI / 2)
        context.fillText(letter, 0, 1)
      })
      continue
    }
    let natural = context.measureText(text).width + apart * text.length
    const squeeze = Math.min(1, (width - 8) / natural)
    context.setTransform(squeeze, 0, 0, 1, x + width / 2, y + ROW / 2 + 1)
    if (!apart) {
      context.fillText(text, 0, 0)
      continue
    }
    let at = -natural / 2
    for (const letter of text) {
      const own = context.measureText(letter).width
      context.fillText(letter, at + (own + apart) / 2, 0)
      at += own + apart
    }
  }
  context.setTransform(1, 0, 0, 1, 0, 0)
}

/** One byte a pixel, a little soft, so that the shader can find a smooth edge in it from very close. */
export function coverage({ data, width, height }, cells) {
  const pixels = new Uint32Array(data.buffer, data.byteOffset, width * height), soft = new Uint8Array(width * height)
  for (const cell of cells) {
    for (let y = Math.max(1, cell.y); y < cell.y + ROW && y < height - 1; y++) {
      for (let i = y * width + cell.x, end = i + cell.width; i < end; i++) {
        soft[i] = ((pixels[i] >>> 24) * 4 + (pixels[i - 1] >>> 24) + (pixels[i + 1] >>> 24) + (pixels[i - width] >>> 24) + (pixels[i + width] >>> 24)) >> 3
      }
    }
  }
  return soft
}
