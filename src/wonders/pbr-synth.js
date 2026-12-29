import * as THREE from 'three'

function makeCanvas(width, height) {
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    return canvas
  }
  return { width, height, getContext: () => null }
}

function makeFilledCanvas(size, colorCss) {
  const c = makeCanvas(size, size)
  const ctx = c.getContext('2d')
  if (ctx) {
    ctx.fillStyle = colorCss
    ctx.fillRect(0, 0, size, size)
  }
  return c
}

function configureTexture(tex, { repeat = [1, 1], srgb = false, maxAnisotropy = 8, clampEdge = false } = {}) {
  tex.wrapS = clampEdge ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping
  tex.wrapT = clampEdge ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping
  tex.repeat.set(repeat[0], repeat[1])
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace
  tex.anisotropy = maxAnisotropy
  tex.generateMipmaps = true
  tex.minFilter = THREE.LinearMipmapLinearFilter
  tex.magFilter = THREE.LinearFilter
  tex.needsUpdate = true
  return tex
}

// Many pictures arrive at once, and each takes a moment to work through: one at a time, with room for a frame between.
const waiting = []
function inTurn(work) {
  if (waiting.push(work) > 1) return
  const next = () => {
    waiting[0]()
    waiting.shift()
    if (waiting.length) setTimeout(next, 0)
  }
  setTimeout(next, 0)
}

/**
 * Synthesizes a complete seamless PBR texture set (Albedo + micro-cavity AO, Tangent-Space Normal Map,
 * and Roughness Map) from a photorealistic albedo image using a wrapped 3x3 Scharr gradient filter
 * and multi-scale local cavity estimation.
 *
 * Pre-allocates all 3 canvases at the final `size x size` resolution so Three.js WebGL2 immutable
 * `texStorage2D` allocations match `texSubImage2D` updates identically on image load.
 */
export function loadPhotorealPbrSet(url, {
  repeat = [1, 1],
  maxAnisotropy = 8,
  size = 512,
  normalStrength = 2.6,
  roughnessMin = 0.48,
  roughnessMax = 0.94,
  invertRoughness = false,
  cavityStrength = 0.28,
  fallbackHex = '#d2bc96',
  clampEdge = false,
} = {}) {
  const midRough = Math.round(((roughnessMin + roughnessMax) * 0.5) * 255)
  const albCanvas = makeFilledCanvas(size, fallbackHex)
  const normCanvas = makeFilledCanvas(size, 'rgb(128,128,255)')
  const roughCanvas = makeFilledCanvas(size, `rgb(${midRough},${midRough},${midRough})`)

  const map = configureTexture(new THREE.CanvasTexture(albCanvas), {
    repeat, srgb: true, maxAnisotropy, clampEdge,
  })
  const normalMap = configureTexture(new THREE.CanvasTexture(normCanvas), {
    repeat, srgb: false, maxAnisotropy, clampEdge,
  })
  const roughnessMap = configureTexture(new THREE.CanvasTexture(roughCanvas), {
    repeat, srgb: false, maxAnisotropy, clampEdge,
  })

  let disposed = false

  if (typeof Image !== 'undefined' && typeof document !== 'undefined' && url) {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.decoding = 'async'
    img.onload = () => inTurn(() => {
      if (disposed) return
      try {
        const w = size
        const h = size
        const srcCanvas = makeCanvas(w, h)
        const srcCtx = srcCanvas.getContext('2d', { willReadFrequently: true })
        const albCtx = albCanvas.getContext('2d')
        const normCtx = normCanvas.getContext('2d')
        const roughCtx = roughCanvas.getContext('2d')
        if (!srcCtx || !albCtx || !normCtx || !roughCtx) return

        srcCtx.drawImage(img, 0, 0, w, h)
        const srcData = srcCtx.getImageData(0, 0, w, h)
        const pixels = srcData.data

        const total = w * h
        const lum = new Float32Array(total)
        let lumSum = 0
        for (let i = 0; i < total; i++) {
          const p = i * 4
          const v = (pixels[p] * 0.299 + pixels[p + 1] * 0.587 + pixels[p + 2] * 0.114) / 255
          lum[i] = v
          lumSum += v
        }
        const meanLum = lumSum / total

        // Fast separable box-blur (radius 3) for macro cavity & relief separation
        const blurH = new Float32Array(total)
        const blur = new Float32Array(total)
        const rad = 3
        const invSpan = 1 / (rad * 2 + 1)
        for (let y = 0; y < h; y++) {
          const row = y * w
          for (let x = 0; x < w; x++) {
            let acc = 0
            for (let k = -rad; k <= rad; k++) {
              acc += lum[row + ((x + k + w) % w)]
            }
            blurH[row + x] = acc * invSpan
          }
        }
        for (let y = 0; y < h; y++) {
          const row = y * w
          for (let x = 0; x < w; x++) {
            let acc = 0
            for (let k = -rad; k <= rad; k++) {
              acc += blurH[((y + k + h) % h) * w + x]
            }
            blur[row + x] = acc * invSpan
          }
        }

        // Combined height field (fine micro-relief + medium structural relief)
        const height = new Float32Array(total)
        for (let i = 0; i < total; i++) {
          height[i] = lum[i] * 0.65 + blur[i] * 0.35
        }

        const normImg = normCtx.createImageData(w, h)
        const nOut = normImg.data
        const roughImg = roughCtx.createImageData(w, h)
        const rOut = roughImg.data
        const albImg = albCtx.createImageData(w, h)
        const aOut = albImg.data

        const strength = normalStrength
        const rRange = roughnessMax - roughnessMin

        for (let y = 0; y < h; y++) {
          const ym = ((y - 1 + h) % h) * w
          const y0 = y * w
          const yp = ((y + 1) % h) * w
          for (let x = 0; x < w; x++) {
            const xm = (x - 1 + w) % w
            const xp = (x + 1) % w

            // 3x3 Scharr gradient kernel for crisp, rotationally balanced tangent normals
            const tl = height[ym + xm], tc = height[ym + x], tr = height[ym + xp]
            const ml = height[y0 + xm],                      mr = height[y0 + xp]
            const bl = height[yp + xm], bc = height[yp + x], br = height[yp + xp]

            const gx = ((tr - tl) * 3 + (mr - ml) * 10 + (br - bl) * 3) / 16
            const gy = ((bl - tl) * 3 + (bc - tc) * 10 + (br - tr) * 3) / 16

            let nx = -gx * strength
            let ny = -gy * strength
            let nz = 1.0
            const invLen = 1 / Math.hypot(nx, ny, nz)
            nx *= invLen
            ny *= invLen
            nz *= invLen

            const idx = y0 + x
            const p = idx * 4

            nOut[p] = Math.round((nx * 0.5 + 0.5) * 255)
            nOut[p + 1] = Math.round((ny * 0.5 + 0.5) * 255)
            nOut[p + 2] = Math.round((nz * 0.5 + 0.5) * 255)
            nOut[p + 3] = 255

            // Cavity: areas recessed below local neighborhood (mortar lines, hieroglyph cuts, rock fissures)
            const localDrop = Math.max(0, blur[idx] - lum[idx])
            const globalDrop = Math.max(0, meanLum - lum[idx])
            const cavity = Math.min(1, localDrop * 3.8 + globalDrop * 0.85)

            // Roughness: dust-filled cavities are matte (high roughness); raised stone/quartz catches crisp raking sun!
            const tRough = invertRoughness ? (1 - lum[idx]) : (1 - Math.min(1, lum[idx] * 0.85 + 0.08))
            const rVal = Math.max(
              roughnessMin,
              Math.min(roughnessMax, roughnessMin + rRange * (tRough * 0.72 + cavity * 0.42)),
            )
            const rByte = Math.round(rVal * 255)
            rOut[p] = rByte
            rOut[p + 1] = rByte
            rOut[p + 2] = rByte
            rOut[p + 3] = 255

            // Subtle cavity AO darkening baked into albedo so crevices stay rich even without UV2!
            const occ = 1 - cavity * cavityStrength
            aOut[p] = Math.round(pixels[p] * occ)
            aOut[p + 1] = Math.round(pixels[p + 1] * occ)
            aOut[p + 2] = Math.round(pixels[p + 2] * occ)
            aOut[p + 3] = 255
          }
        }

        // Write synthesized data into the exact same pre-allocated canvases so WebGL2 texSubImage2D succeeds
        albCtx.putImageData(albImg, 0, 0)
        normCtx.putImageData(normImg, 0, 0)
        roughCtx.putImageData(roughImg, 0, 0)

        map.needsUpdate = true
        normalMap.needsUpdate = true
        roughnessMap.needsUpdate = true
      } catch {
        // Keep clean fallback textures if canvas readback fails
      }
    })
    img.src = url
  }

  return {
    map,
    normalMap,
    roughnessMap,
    dispose() {
      disposed = true
      map.dispose()
      normalMap.dispose()
      roughnessMap.dispose()
    },
  }
}
