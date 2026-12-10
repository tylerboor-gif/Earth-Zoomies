import * as THREE from 'three'

function seededRandom(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
}

function makeCanvasTexture(canvas, { srgb = true, repeat = [1, 1], anisotropy = 4 } = {}) {
  const tex = new THREE.CanvasTexture(canvas)
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping
  tex.repeat.set(repeat[0], repeat[1])
  tex.anisotropy = anisotropy
  tex.needsUpdate = true
  return tex
}

function createMarbleTextures(maxAnisotropy) {
  const size = 512
  const colorCanvas = document.createElement('canvas')
  const bumpCanvas = document.createElement('canvas')
  colorCanvas.width = colorCanvas.height = size
  bumpCanvas.width = bumpCanvas.height = size
  const ctx = colorCanvas.getContext('2d')
  const bctx = bumpCanvas.getContext('2d')
  const rand = seededRandom(48102)

  // Warm sun-baked Pentelic travertine-ivory
  ctx.fillStyle = '#ddd2be'
  ctx.fillRect(0, 0, size, size)
  bctx.fillStyle = '#888888'
  bctx.fillRect(0, 0, size, size)

  const rows = 8
  const rowH = size / rows
  for (let r = 0; r < rows; r++) {
    const y = r * rowH
    const cols = 4
    const colW = size / cols
    const offset = (r % 2) * (colW * 0.5)
    for (let c = -1; c <= cols; c++) {
      const x = c * colW + offset
      const v = 212 + Math.floor((rand() - 0.5) * 28)
      ctx.fillStyle = `rgb(${v}, ${v - 10}, ${v - 24})`
      ctx.fillRect(x + 2, y + 2, colW - 4, rowH - 4)
      ctx.strokeStyle = 'rgba(84, 70, 52, 0.52)'
      ctx.lineWidth = 2.5
      ctx.strokeRect(x + 1, y + 1, colW - 2, rowH - 2)

      const bv = 138 + Math.floor((rand() - 0.5) * 22)
      bctx.fillStyle = `rgb(${bv},${bv},${bv})`
      bctx.fillRect(x + 3, y + 3, colW - 6, rowH - 6)
      bctx.strokeStyle = '#303030'
      bctx.lineWidth = 3
      bctx.strokeRect(x + 1, y + 1, colW - 2, rowH - 2)
    }
  }

  for (let v = 0; v < 56; v++) {
    ctx.strokeStyle = v % 3 === 0 ? 'rgba(148, 126, 98, 0.24)' : 'rgba(116, 104, 88, 0.16)'
    ctx.lineWidth = 0.8 + rand() * 2.1
    ctx.beginPath()
    let x = rand() * size
    let y = rand() * size
    ctx.moveTo(x, y)
    for (let s = 0; s < 5; s++) {
      x += 20 + rand() * 48
      y += (rand() - 0.35) * 32
      ctx.lineTo(x, y)
    }
    ctx.stroke()
  }

  return {
    map: makeCanvasTexture(colorCanvas, { srgb: true, anisotropy: maxAnisotropy }),
    bumpMap: makeCanvasTexture(bumpCanvas, { srgb: false, anisotropy: maxAnisotropy }),
  }
}

function createBronzeTextures(maxAnisotropy) {
  const size = 512
  const colorCanvas = document.createElement('canvas')
  const roughCanvas = document.createElement('canvas')
  const bumpCanvas = document.createElement('canvas')
  colorCanvas.width = colorCanvas.height = size
  roughCanvas.width = roughCanvas.height = size
  bumpCanvas.width = bumpCanvas.height = size
  const ctx = colorCanvas.getContext('2d')
  const rctx = roughCanvas.getContext('2d')
  const bctx = bumpCanvas.getContext('2d')
  const rand = seededRandom(99213)

  // Luminous museum-grade sunlit antique Greek bronze (warm golden-ochre bronze, NEVER dark melted chocolate!)
  ctx.fillStyle = '#c59656'
  ctx.fillRect(0, 0, size, size)
  rctx.fillStyle = '#787878' // ~0.47 satin cast bronze roughness
  rctx.fillRect(0, 0, size, size)
  bctx.fillStyle = '#808080'
  bctx.fillRect(0, 0, size, size)

  for (let i = 0; i < 900; i++) {
    const x = rand() * size
    const y = rand() * size
    const rx = 5 + rand() * 24
    const ry = 4 + rand() * 18
    const ang = rand() * Math.PI
    const kind = rand()
    if (kind < 0.46) {
      // Burnished sunlit bronze sheen
      ctx.fillStyle = `rgba(${218 + Math.floor(rand() * 30)}, ${168 + Math.floor(rand() * 26)}, ${96 + Math.floor(rand() * 22)}, 0.16)`
      rctx.fillStyle = 'rgba(84, 84, 84, 0.24)'
      bctx.fillStyle = 'rgba(156, 156, 156, 0.20)'
    } else if (kind < 0.74) {
      // Aged warm umber bronze variation
      ctx.fillStyle = `rgba(${114 + Math.floor(rand() * 28)}, ${82 + Math.floor(rand() * 22)}, ${44 + Math.floor(rand() * 16)}, 0.16)`
      rctx.fillStyle = 'rgba(148, 148, 148, 0.22)'
      bctx.fillStyle = 'rgba(102, 102, 102, 0.18)'
    } else {
      // Authentic Aegean sea-salt turquoise verdigris flecks
      ctx.fillStyle = `rgba(${76 + Math.floor(rand() * 26)}, ${146 + Math.floor(rand() * 34)}, ${126 + Math.floor(rand() * 26)}, 0.15)`
      rctx.fillStyle = 'rgba(195, 195, 195, 0.28)'
      bctx.fillStyle = 'rgba(142, 142, 142, 0.16)'
    }
    ctx.beginPath()
    ctx.ellipse(x, y, rx, ry, ang, 0, Math.PI * 2)
    ctx.fill()
    rctx.beginPath()
    rctx.ellipse(x, y, rx, ry, ang, 0, Math.PI * 2)
    rctx.fill()
    bctx.beginPath()
    bctx.ellipse(x, y, rx, ry, ang, 0, Math.PI * 2)
    bctx.fill()
  }

  // Subtle hammered cast-bronze panel seams
  ctx.strokeStyle = 'rgba(66, 46, 24, 0.24)'
  ctx.lineWidth = 1.4
  bctx.strokeStyle = 'rgba(48, 48, 48, 0.45)'
  bctx.lineWidth = 1.8
  for (let y = 64; y < size; y += 64) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(size, y); ctx.stroke()
    bctx.beginPath(); bctx.moveTo(0, y); bctx.lineTo(size, y); bctx.stroke()
  }

  return {
    map: makeCanvasTexture(colorCanvas, { srgb: true, anisotropy: maxAnisotropy }),
    roughnessMap: makeCanvasTexture(roughCanvas, { srgb: false, anisotropy: maxAnisotropy }),
    bumpMap: makeCanvasTexture(bumpCanvas, { srgb: false, anisotropy: maxAnisotropy }),
  }
}

// Sun-baked Mediterranean Clay Barrel-Tile / Pantile Roof Texture (warm sienna/ochre terracotta, crisp ridge channels!)
function createTerracottaRoofTextures(maxAnisotropy) {
  const size = 512
  const canvas = document.createElement('canvas')
  const bump = document.createElement('canvas')
  canvas.width = canvas.height = size
  bump.width = bump.height = size
  const ctx = canvas.getContext('2d')
  const bctx = bump.getContext('2d')
  const rand = seededRandom(55281)

  ctx.fillStyle = '#b95d38'
  ctx.fillRect(0, 0, size, size)
  bctx.fillStyle = '#606060'
  bctx.fillRect(0, 0, size, size)

  const cols = 16
  const rows = 10
  const colW = size / cols
  const rowH = size / rows

  for (let r = 0; r < rows; r++) {
    const y = r * rowH
    for (let c = 0; c < cols; c++) {
      const x = c * colW
      const jitter = Math.floor((rand() - 0.5) * 42)
      const rCol = Math.min(235, Math.max(150, 198 + jitter))
      const gCol = Math.min(148, Math.max(78, 108 + Math.floor(jitter * 0.65)))
      const bCol = Math.min(98, Math.max(48, 68 + Math.floor(jitter * 0.45)))

      const grad = ctx.createLinearGradient(x, y, x + colW, y)
      grad.addColorStop(0, `rgb(${Math.floor(rCol * 0.52)}, ${Math.floor(gCol * 0.48)}, ${Math.floor(bCol * 0.46)})`)
      grad.addColorStop(0.32, `rgb(${rCol}, ${gCol}, ${bCol})`)
      grad.addColorStop(0.62, `rgb(${Math.min(248, rCol + 26)}, ${Math.min(168, gCol + 20)}, ${Math.min(114, bCol + 14)})`)
      grad.addColorStop(1, `rgb(${Math.floor(rCol * 0.45)}, ${Math.floor(gCol * 0.42)}, ${Math.floor(bCol * 0.40)})`)
      ctx.fillStyle = grad
      ctx.fillRect(x, y, colW, rowH)

      ctx.fillStyle = 'rgba(32, 16, 8, 0.52)'
      ctx.fillRect(x, y + rowH - 5, colW, 5)

      const bgrad = bctx.createLinearGradient(x, y, x + colW, y)
      bgrad.addColorStop(0, '#2c2c2c')
      bgrad.addColorStop(0.5, '#f0f0f0')
      bgrad.addColorStop(1, '#262626')
      bctx.fillStyle = bgrad
      bctx.fillRect(x, y, colW, rowH - 4)
      bctx.fillStyle = '#1a1a1a'
      bctx.fillRect(x, y + rowH - 4, colW, 4)
    }
  }

  return {
    map: makeCanvasTexture(canvas, { srgb: true, repeat: [2, 2], anisotropy: maxAnisotropy }),
    bumpMap: makeCanvasTexture(bump, { srgb: false, repeat: [2, 2], anisotropy: maxAnisotropy }),
  }
}

// Authentic Greek Rhodian Waterfront Villa Facade: limewashed plaster, stone base, blue/cedar shutters & arched doors
function createGreekVillaTextures(maxAnisotropy) {
  const size = 512
  const canvas = document.createElement('canvas')
  const bump = document.createElement('canvas')
  canvas.width = canvas.height = size
  bump.width = bump.height = size
  const ctx = canvas.getContext('2d')
  const bctx = bump.getContext('2d')
  const rand = seededRandom(77419)

  ctx.fillStyle = '#e2dacb'
  ctx.fillRect(0, 0, size, size)
  bctx.fillStyle = '#909090'
  bctx.fillRect(0, 0, size, size)

  for (let i = 0; i < 650; i++) {
    const shade = 208 + Math.floor((rand() - 0.5) * 26)
    ctx.fillStyle = `rgba(${shade}, ${shade - 6}, ${shade - 15}, 0.22)`
    ctx.fillRect(rand() * size, rand() * size, 10 + rand() * 28, 6 + rand() * 18)
  }

  const baseTop = 365
  ctx.fillStyle = '#b9ab94'
  ctx.fillRect(0, baseTop, size, size - baseTop)
  ctx.strokeStyle = 'rgba(72, 60, 46, 0.36)'
  ctx.lineWidth = 2
  for (let r = 0; r < 4; r++) {
    const y = baseTop + r * 37
    const offset = (r % 2) * 32
    for (let x = -32; x < size + 32; x += 64) {
      const sv = 178 + Math.floor((rand() - 0.5) * 24)
      ctx.fillStyle = `rgb(${sv}, ${sv - 10}, ${sv - 24})`
      ctx.fillRect(x + offset + 1, y + 1, 62, 35)
      ctx.strokeRect(x + offset, y, 64, 37)
      bctx.strokeStyle = '#3a3a3a'
      bctx.strokeRect(x + offset, y, 64, 37)
    }
  }

  ctx.fillStyle = '#cbbba1'
  ctx.fillRect(0, 244, size, 12)
  ctx.fillStyle = 'rgba(58, 48, 36, 0.28)'
  ctx.fillRect(0, 256, size, 6)
  ctx.fillStyle = '#c9baa0'
  ctx.fillRect(0, 0, size, 16)
  ctx.fillStyle = 'rgba(52, 42, 30, 0.32)'
  ctx.fillRect(0, 16, size, 8)

  const winCols = [72, 224, 376]
  const drawShutteredWindow = (x, y, w, h, shutterCol, warmGlow = false) => {
    ctx.fillStyle = 'rgba(34, 28, 22, 0.34)'
    ctx.fillRect(x - 6, y + 6, w + 12, h + 10)
    ctx.fillStyle = '#cfc2ad'
    ctx.fillRect(x - 6, y - 6, w + 12, h + 12)
    const g = ctx.createLinearGradient(x, y, x, y + h)
    if (warmGlow) {
      g.addColorStop(0, '#4f3822')
      g.addColorStop(1, '#8c5e2c')
    } else {
      g.addColorStop(0, '#1c2b38')
      g.addColorStop(1, '#314656')
    }
    ctx.fillStyle = g
    ctx.fillRect(x, y, w, h)
    ctx.fillStyle = '#d9d0be'
    ctx.fillRect(x + w * 0.47, y, 4, h)
    ctx.fillRect(x, y + h * 0.46, w, 4)
    const sw = 24
    for (const sx of [x - sw - 3, x + w + 3]) {
      ctx.fillStyle = shutterCol
      ctx.fillRect(sx, y - 2, sw, h + 4)
      ctx.fillStyle = 'rgba(18, 26, 34, 0.28)'
      for (let ly = y + 4; ly < y + h; ly += 8) ctx.fillRect(sx + 2, ly, sw - 4, 2)
    }
    ctx.fillStyle = '#dfd4c0'
    ctx.fillRect(x - 10, y + h + 4, w + 20, 8)
    bctx.fillStyle = '#262626'
    bctx.fillRect(x, y, w, h)
  }

  for (const [idx, cx] of winCols.entries()) {
    drawShutteredWindow(cx, 78, 64, 108, idx === 1 ? '#295d84' : '#316a8e', idx === 1)
  }

  const archDoor = (cx, topY, w, h) => {
    const r = w * 0.5
    ctx.fillStyle = '#3d2818'
    ctx.beginPath()
    ctx.arc(cx, topY + r, r, Math.PI, 0)
    ctx.lineTo(cx + r, topY + h)
    ctx.lineTo(cx - r, topY + h)
    ctx.closePath()
    ctx.fill()
    ctx.strokeStyle = 'rgba(20, 12, 6, 0.48)'
    ctx.lineWidth = 2
    for (let px = cx - r + 10; px < cx + r; px += 12) {
      ctx.beginPath(); ctx.moveTo(px, topY + 6); ctx.lineTo(px, topY + h); ctx.stroke()
    }
    ctx.strokeStyle = '#d8cbb4'
    ctx.lineWidth = 8
    ctx.beginPath()
    ctx.arc(cx, topY + r, r + 3, Math.PI, 0)
    ctx.stroke()
  }
  archDoor(256, 306, 78, 206)
  drawShutteredWindow(72, 314, 62, 92, '#7d4d2c', false)
  drawShutteredWindow(378, 314, 62, 92, '#7d4d2c', false)

  return {
    map: makeCanvasTexture(canvas, { srgb: true, anisotropy: maxAnisotropy }),
    bumpMap: makeCanvasTexture(bump, { srgb: false, anisotropy: maxAnisotropy }),
  }
}

// Weathered Rhodian Limestone Windmill Tower Masonry
function createWindmillStoneTexture(maxAnisotropy) {
  const size = 512
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')
  const rand = seededRandom(33018)

  ctx.fillStyle = '#d2c3a8'
  ctx.fillRect(0, 0, size, size)

  const rows = 14
  const rowH = size / rows
  for (let r = 0; r < rows; r++) {
    const y = r * rowH
    const cols = 8
    const colW = size / cols
    const offset = (r % 2) * (colW * 0.5)
    for (let c = -1; c <= cols; c++) {
      const x = c * colW + offset
      const v = 196 + Math.floor((rand() - 0.5) * 34)
      ctx.fillStyle = `rgb(${v}, ${v - 14}, ${v - 32})`
      ctx.fillRect(x + 1, y + 1, colW - 2, rowH - 2)
      ctx.strokeStyle = 'rgba(84, 70, 52, 0.42)'
      ctx.lineWidth = 2
      ctx.strokeRect(x, y, colW, rowH)
    }
  }
  ctx.fillStyle = '#3b2616'
  ctx.fillRect(226, 384, 60, 128)
  ctx.strokeStyle = '#e0d2ba'
  ctx.lineWidth = 6
  ctx.strokeRect(226, 384, 60, 128)

  for (const wx of [110, 370]) {
    ctx.fillStyle = '#252d36'
    ctx.fillRect(wx, 180, 32, 48)
    ctx.strokeStyle = '#dfd0b8'
    ctx.lineWidth = 4
    ctx.strokeRect(wx, 180, 32, 48)
  }

  return makeCanvasTexture(canvas, { srgb: true, anisotropy: maxAnisotropy })
}

// Classical Greek Striped Woven Linen Sail & Market Canopy Texture
function createSailTexture(primaryHex, stripeHex, maxAnisotropy) {
  const size = 256
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = primaryHex
  ctx.fillRect(0, 0, size, size)
  ctx.fillStyle = stripeHex
  for (let x = 24; x < size; x += 64) ctx.fillRect(x, 0, 24, size)
  ctx.strokeStyle = 'rgba(42, 32, 20, 0.14)'
  ctx.lineWidth = 1
  for (let i = 0; i < size; i += 16) {
    ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, size); ctx.stroke()
    ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(size, i); ctx.stroke()
  }
  return makeCanvasTexture(canvas, { srgb: true, anisotropy: maxAnisotropy })
}

// High-detail alpha-tested Mediterranean Botanical Foliage Sprigs (Pine boughs, Olive clusters, Cypress sprays!)
function createBotanicalFoliageTexture(kind, maxAnisotropy) {
  const size = 512
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')
  ctx.clearRect(0, 0, size, size)
  const rand = seededRandom(kind === 'pine' ? 11402 : kind === 'olive' ? 22819 : 33941)

  if (kind === 'pine') {
    // Radiating Mediterranean Stone Pine needle rosettes & feathery conifer boughs
    const cx = size * 0.5, cy = size * 0.5
    // Woody branch skeleton
    ctx.strokeStyle = '#4c3522'
    ctx.lineWidth = 6
    for (let b = 0; b < 7; b++) {
      const a = (b / 7) * Math.PI * 2 + (rand() - 0.5) * 0.35
      ctx.beginPath()
      ctx.moveTo(cx, cy)
      ctx.lineTo(cx + Math.cos(a) * 145, cy + Math.sin(a) * 145)
      ctx.stroke()
    }
    // Dense needle tufts clustered around branch tips
    for (let c = 0; c < 46; c++) {
      const ang = rand() * Math.PI * 2
      const dist = Math.pow(rand(), 0.72) * 165
      const tx = cx + Math.cos(ang) * dist
      const ty = cy + Math.sin(ang) * dist
      const needles = 28
      for (let n = 0; n < needles; n++) {
        const na = (n / needles) * Math.PI * 2 + rand() * 0.25
        const len = 24 + rand() * 34
        const shade = 0.65 + (dist / 170) * 0.35 + (rand() - 0.5) * 0.18
        const r = Math.floor(38 * shade)
        const g = Math.floor(78 * shade)
        const bl = Math.floor(34 * shade)
        ctx.strokeStyle = `rgb(${r}, ${g}, ${bl})`
        ctx.lineWidth = 2.6 + rand() * 1.6
        ctx.beginPath()
        ctx.moveTo(tx, ty)
        ctx.lineTo(tx + Math.cos(na) * len, ty + Math.sin(na) * len)
        ctx.stroke()
      }
    }
  } else if (kind === 'olive') {
    // Silvery-sage Aegean olive leaf sprays (delicate pointed elliptical leaves!)
    const cx = size * 0.5, cy = size * 0.5
    for (let i = 0; i < 420; i++) {
      const ang = rand() * Math.PI * 2
      const dist = Math.pow(rand(), 0.65) * 205
      const lx = cx + Math.cos(ang) * dist
      const ly = cy + Math.sin(ang) * dist
      const rot = ang + (rand() - 0.5) * 1.4
      const silver = rand() > 0.55
      const l = 0.72 + rand() * 0.38
      ctx.fillStyle = silver
        ? `rgb(${Math.floor(108 * l)}, ${Math.floor(124 * l)}, ${Math.floor(88 * l)})`
        : `rgb(${Math.floor(66 * l)}, ${Math.floor(86 * l)}, ${Math.floor(48 * l)})`
      ctx.save()
      ctx.translate(lx, ly)
      ctx.rotate(rot)
      ctx.beginPath()
      ctx.ellipse(0, 0, 14 + rand() * 9, 4.8 + rand() * 2.5, 0, 0, Math.PI * 2)
      ctx.fill()
      ctx.restore()
    }
  } else {
    // Upright feathered Italian Cypress foliage frond (pointed narrow flame silhouette!)
    for (let i = 0; i < 520; i++) {
      const v = rand() // 0 = top tip, 1 = bottom base
      const y = 26 + v * 460
      const maxHalfW = Math.sin(Math.pow(v, 0.72) * Math.PI) * 145
      const x = 256 + (rand() * 2 - 1) * maxHalfW
      const l = 0.60 + (1 - v) * 0.32 + (rand() - 0.5) * 0.25
      ctx.fillStyle = `rgb(${Math.floor(32 * l)}, ${Math.floor(68 * l)}, ${Math.floor(34 * l)})`
      ctx.save()
      ctx.translate(x, y)
      ctx.rotate((x < 256 ? -0.35 : 0.35) + (rand() - 0.5) * 0.3)
      ctx.beginPath()
      ctx.ellipse(0, 0, 7 + rand() * 7, 18 + rand() * 14, 0, 0, Math.PI * 2)
      ctx.fill()
      ctx.restore()
    }
  }

  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = maxAnisotropy
  tex.needsUpdate = true
  return tex
}

// World-Space Triplanar Stone & Masonry Projection: ZERO stretched UVs on giant 270m quays, piers, or cliffs!
function applyWorldTriplanarStone(material, { blockScale = 0.14, seaWet = true, isLimestoneRock = false } = {}) {
  material.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRhodesPos;\nvarying vec3 vRhodesNorm;')
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
        vec4 rhWp = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          rhWp = instanceMatrix * rhWp;
        #endif
        rhWp = modelMatrix * rhWp;
        vRhodesPos = rhWp.xyz;
        vec3 rhN = objectNormal;
        #ifdef USE_INSTANCING
          rhN = mat3(instanceMatrix) * rhN;
        #endif
        vRhodesNorm = normalize(mat3(modelMatrix) * rhN);
      `)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vRhodesPos;
        varying vec3 vRhodesNorm;
        float rhHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float rhNoise(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(rhHash(i), rhHash(i + vec2(1.0, 0.0)), u.x),
            mix(rhHash(i + vec2(0.0, 1.0)), rhHash(i + 1.0), u.x),
            u.y
          );
        }
      `)
      .replace('#include <map_fragment>', `
        #ifdef USE_MAP
          vec3 blend = pow(abs(vRhodesNorm), vec3(6.0));
          blend /= max(blend.x + blend.y + blend.z, 0.0001);
          vec4 txX = texture2D(map, vRhodesPos.zy * ${blockScale.toFixed(4)});
          vec4 txY = texture2D(map, vRhodesPos.xz * ${(blockScale * 0.85).toFixed(4)});
          vec4 txZ = texture2D(map, vRhodesPos.xy * ${blockScale.toFixed(4)});
          diffuseColor *= txX * blend.x + txY * blend.y + txZ * blend.z;
        #endif
      `)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float grain = rhNoise(vRhodesPos.xz * 0.42 + vRhodesPos.y * 0.35);
        float fineGrain = rhNoise(vRhodesPos.xz * 1.9 - vRhodesPos.y * 1.4);
        ${isLimestoneRock ? `
          // Stratified pale Aegean karst limestone bedding planes & sun-bleached top ledges!
          float strata = 0.5 + 0.5 * sin(vRhodesPos.y * 2.1 + grain * 3.8);
          vec3 cliffBase = mix(vec3(0.76, 0.72, 0.65), vec3(0.96, 0.93, 0.86), strata * 0.65 + fineGrain * 0.35);
          // Warm pale sun-bleached limestone crest on upward ledges
          cliffBase = mix(cliffBase, vec3(0.95, 0.91, 0.82), smoothstep(0.55, 0.95, vRhodesNorm.y) * 0.45);
          // Subtle Mediterranean ochre mineral veins
          cliffBase = mix(cliffBase, vec3(0.78, 0.67, 0.52), smoothstep(0.68, 0.92, grain) * 0.35);
          diffuseColor.rgb = cliffBase * (0.86 + fineGrain * 0.24);
          // Dark wet charcoal/olive tide-line right where the Aegean swells wash the rock
          float wetBand = 1.0 - smoothstep(-0.2, 2.1, vRhodesPos.y + grain * 0.6);
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.36, 0.42, 0.40), wetBand * 0.86);
        ` : `
          // Natural Pentelic travertine weathering, subtle warm ochre stain & sea-spray waterline darkening
          diffuseColor.rgb *= 0.88 + grain * 0.16 + fineGrain * 0.08;
          ${seaWet ? `
            float seaDamp = 1.0 - smoothstep(0.0, 2.6, vRhodesPos.y + grain * 0.4);
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.46, 0.52, 0.48), seaDamp * 0.80);
          ` : ''}
        `}
      `)
  }
}

// World-Space Terracotta Barrel-Tile Roof Shader: guarantees crisp Mediterranean roof tiles even on huge ExtrudeGeometry stoas!
function applyWorldRoofTiles(material) {
  material.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRoofPos;\nvarying vec3 vRoofNorm;')
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
        vec4 rfWp = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          rfWp = instanceMatrix * rfWp;
        #endif
        rfWp = modelMatrix * rfWp;
        vRoofPos = rfWp.xyz;
        vec3 rfN = objectNormal;
        #ifdef USE_INSTANCING
          rfN = mat3(instanceMatrix) * rfN;
        #endif
        vRoofNorm = normalize(mat3(modelMatrix) * rfN);
      `)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRoofPos;\nvarying vec3 vRoofNorm;')
      .replace('#include <map_fragment>', `
        #ifdef USE_MAP
          vec2 roofUv = abs(vRoofNorm.x) > abs(vRoofNorm.z)
            ? vec2(vRoofPos.z, vRoofPos.x + vRoofPos.y * 1.4) * 0.24
            : vec2(vRoofPos.x, vRoofPos.z + vRoofPos.y * 1.4) * 0.24;
          diffuseColor *= texture2D(map, roofUv);
        #endif
      `)
  }
}

// Luminous Ancient Greek Burnished Bronze + Sea-Salt Verdigris Patina + Warm Torch Radiance!
function applyAegeanBronzePatina(material) {
  material.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBronzePos;\nvarying vec3 vBronzeNorm;')
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
        vec4 brWp = modelMatrix * vec4(transformed, 1.0);
        vBronzePos = brWp.xyz;
        vBronzeNorm = normalize(mat3(modelMatrix) * objectNormal);
      `)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBronzePos;\nvarying vec3 vBronzeNorm;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        // Rich coastal bronze weathering: turquoise verdigris pooling on upward ledges & seams
        float patNoise = 0.5 + 0.5 * sin(vBronzePos.x * 0.65 + vBronzePos.y * 0.55) * cos(vBronzePos.z * 0.72 - vBronzePos.y * 0.42);
        float verdigris = smoothstep(0.28, 0.88, vBronzeNorm.y) * smoothstep(0.30, 0.80, patNoise) * 0.48;
        vec3 patinaCol = vec3(0.28, 0.56, 0.48);
        diffuseColor.rgb = mix(diffuseColor.rgb, patinaCol, verdigris);
        // Subtle sculptural cavity shading underneath overhangs
        float underCrevice = smoothstep(0.10, -0.78, vBronzeNorm.y);
        diffuseColor.rgb *= 1.0 - underCrevice * 0.26;
        // Warm amber-gold glow from Helios's roaring beacon torch illuminating his face, shoulder & chest!
        float torchDist = length(vBronzePos - vec3(11.4, 62.0, -2.0));
        float torchWarm = exp(-torchDist * 0.036);
        diffuseColor.rgb += vec3(0.32, 0.18, 0.04) * torchWarm;
      `)
  }
}

export function createRhodesMaterials({ maxAnisotropy = 4 } = {}) {
  const marbleTex = createMarbleTextures(maxAnisotropy)
  const bronzeTex = createBronzeTextures(maxAnisotropy)
  const roofTex = createTerracottaRoofTextures(maxAnisotropy)
  const villaTex = createGreekVillaTextures(maxAnisotropy)
  const windmillTex = createWindmillStoneTexture(maxAnisotropy)
  const sailCrimsonTex = createSailTexture('#9e2922', '#efe2c8', maxAnisotropy)
  const sailIvoryTex = createSailTexture('#efe2c8', '#b83c2a', maxAnisotropy)
  const sailAegeanTex = createSailTexture('#1b5278', '#efe2c8', maxAnisotropy)
  const awningOchreTex = createSailTexture('#c4742a', '#efe2c8', maxAnisotropy)

  const pineLeafTex = createBotanicalFoliageTexture('pine', maxAnisotropy)
  const oliveLeafTex = createBotanicalFoliageTexture('olive', maxAnisotropy)
  const cypressLeafTex = createBotanicalFoliageTexture('cypress', maxAnisotropy)

  const marble = new THREE.MeshStandardMaterial({
    color: '#ece2d0',
    map: marbleTex.map,
    roughness: 0.74,
    metalness: 0.02,
  })
  applyWorldTriplanarStone(marble, { blockScale: 0.14, seaWet: true })

  const warmMarble = new THREE.MeshStandardMaterial({
    color: '#dcc9ab',
    map: marbleTex.map,
    roughness: 0.78,
    metalness: 0.02,
  })
  applyWorldTriplanarStone(warmMarble, { blockScale: 0.15, seaWet: true })

  // Sun-bleached pale Aegean coastal limestone sea-crags (pure organic strata — NO brick lines!)
  const limestone = new THREE.MeshStandardMaterial({
    color: '#d8cfc0',
    roughness: 0.94,
    metalness: 0.01,
  })
  applyWorldTriplanarStone(limestone, { blockScale: 0.08, seaWet: true, isLimestoneRock: true })

  // Monumental sunlit antique Corinthian bronze (rich warm bronze highlights + authentic verdigris patina)
  const bronze = new THREE.MeshStandardMaterial({
    color: '#c9975a',
    map: bronzeTex.map,
    roughnessMap: bronzeTex.roughnessMap,
    bumpMap: bronzeTex.bumpMap,
    bumpScale: 0.12,
    metalness: 0.68,
    roughness: 0.50,
    envMapIntensity: 0.74,
  })
  applyAegeanBronzePatina(bronze)

  const darkBronze = new THREE.MeshStandardMaterial({
    color: '#8a693e',
    map: bronzeTex.map,
    roughnessMap: bronzeTex.roughnessMap,
    bumpMap: bronzeTex.bumpMap,
    bumpScale: 0.14,
    metalness: 0.68,
    roughness: 0.54,
    envMapIntensity: 0.70,
  })
  applyAegeanBronzePatina(darkBronze)

  const cloakBronze = new THREE.MeshStandardMaterial({
    color: '#a86b44',
    map: bronzeTex.map,
    roughnessMap: bronzeTex.roughnessMap,
    bumpMap: bronzeTex.bumpMap,
    bumpScale: 0.10,
    metalness: 0.58,
    roughness: 0.58,
    side: THREE.DoubleSide,
    envMapIntensity: 0.72,
  })
  applyAegeanBronzePatina(cloakBronze)

  const sunGold = new THREE.MeshStandardMaterial({
    color: '#e5b858',
    roughnessMap: bronzeTex.roughnessMap,
    metalness: 0.84,
    roughness: 0.30,
    emissive: '#5a3206',
    emissiveIntensity: 0.22,
    envMapIntensity: 0.95,
  })

  // Crisp world-mapped warm Mediterranean terracotta clay barrel-tiles (for stoas & temple!)
  const terracotta = new THREE.MeshStandardMaterial({
    color: '#e8a27c',
    map: roofTex.map,
    roughness: 0.84,
    metalness: 0.02,
  })
  applyWorldRoofTiles(terracotta)

  const villaWall = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    map: villaTex.map,
    bumpMap: villaTex.bumpMap,
    bumpScale: 0.06,
    roughness: 0.88,
    metalness: 0.01,
  })

  const villaRoof = new THREE.MeshStandardMaterial({
    color: '#f2c8b0',
    map: roofTex.map,
    bumpMap: roofTex.bumpMap,
    bumpScale: 0.10,
    roughness: 0.84,
    metalness: 0.02,
  })

  const windmillStone = new THREE.MeshStandardMaterial({
    color: '#e0d2ba',
    map: windmillTex,
    roughness: 0.86,
    metalness: 0.02,
  })

  const whitewash = new THREE.MeshStandardMaterial({
    color: '#e4dac8',
    map: marbleTex.map,
    roughness: 0.86,
    metalness: 0.01,
  })

  const sailMats = [
    new THREE.MeshStandardMaterial({ map: sailCrimsonTex, roughness: 0.82, side: THREE.DoubleSide }),
    new THREE.MeshStandardMaterial({ map: sailIvoryTex, roughness: 0.84, side: THREE.DoubleSide }),
    new THREE.MeshStandardMaterial({ map: sailAegeanTex, roughness: 0.82, side: THREE.DoubleSide }),
    new THREE.MeshStandardMaterial({ map: awningOchreTex, roughness: 0.84, side: THREE.DoubleSide }),
  ]

  // Alpha-tested botanical foliage materials with real shadows & subtle Mediterranean sun translucency
  const makeFoliageMat = tex => new THREE.MeshStandardMaterial({
    map: tex,
    alphaTest: 0.36,
    side: THREE.DoubleSide,
    roughness: 0.86,
    metalness: 0.0,
    vertexColors: true,
  })
  const pineFoliageMat = makeFoliageMat(pineLeafTex)
  const oliveFoliageMat = makeFoliageMat(oliveLeafTex)
  const cypressFoliageMat = makeFoliageMat(cypressLeafTex)
  const barkMat = new THREE.MeshStandardMaterial({ color: '#5d432c', roughness: 0.94, metalness: 0.0 })

  const flameClock = { value: 0 }
  const torchFlame = new THREE.ShaderMaterial({
    uniforms: { clock: flameClock },
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
    side: THREE.DoubleSide,
    vertexShader: `
      uniform float clock;
      varying vec2 vUv;
      varying float vHeight;
      void main() {
        vUv = uv;
        vHeight = uv.y;
        vec3 p = position;
        float sway = sin(clock * 5.2 + p.y * 0.9 + p.x * 1.4) * 0.34 * uv.y;
        float flutter = cos(clock * 8.4 + p.y * 1.6 - p.z * 1.8) * 0.18 * uv.y;
        p.x += sway;
        p.z += flutter;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: `
      uniform float clock;
      varying vec2 vUv;
      varying float vHeight;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), u.x),
          u.y
        );
      }
      void main() {
        vec2 q = vec2(vUv.x * 4.5, vUv.y * 3.4 - clock * 2.8);
        float n = noise(q) * 0.65 + noise(q * 2.1 + vec2(3.1, -clock * 1.8)) * 0.35;
        float center = 1.0 - abs(vUv.x * 2.0 - 1.0);
        float tongue = smoothstep(0.10, 0.82, center * (1.28 - vHeight * 0.72) + (n - 0.42) * 0.55);
        float fade = smoothstep(0.0, 0.12, vHeight) * (1.0 - smoothstep(0.65, 1.0, vHeight));
        float intensity = tongue * fade;
        if (intensity < 0.03) discard;
        vec3 deepOrange = vec3(1.15, 0.24, 0.02);
        vec3 gold = vec3(1.85, 0.92, 0.16);
        vec3 whiteHot = vec3(2.4, 1.95, 1.15);
        vec3 col = mix(deepOrange, gold, smoothstep(0.12, 0.60, intensity));
        col = mix(col, whiteHot, smoothstep(0.58, 0.95, intensity * (1.15 - vHeight * 0.45)));
        gl_FragColor = vec4(col, clamp(intensity * 1.15, 0.0, 0.96));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  })

  const allTextures = [
    marbleTex.map, marbleTex.bumpMap,
    bronzeTex.map, bronzeTex.roughnessMap, bronzeTex.bumpMap,
    roofTex.map, roofTex.bumpMap,
    villaTex.map, villaTex.bumpMap,
    windmillTex, sailCrimsonTex, sailIvoryTex, sailAegeanTex, awningOchreTex,
    pineLeafTex, oliveLeafTex, cypressLeafTex,
  ]
  const allMaterials = [
    marble, warmMarble, bronze, darkBronze, cloakBronze,
    sunGold, terracotta, villaWall, villaRoof, windmillStone,
    whitewash, limestone, torchFlame,
    pineFoliageMat, oliveFoliageMat, cypressFoliageMat, barkMat,
    ...sailMats,
  ]

  return {
    marble,
    warmMarble,
    bronze,
    darkBronze,
    cloakBronze,
    sunGold,
    terracotta,
    villaWall,
    villaRoof,
    windmillStone,
    whitewash,
    limestone,
    sailMats,
    pineFoliageMat,
    oliveFoliageMat,
    cypressFoliageMat,
    barkMat,
    torchFlame,
    update(time) {
      flameClock.value = time
    },
    dispose() {
      for (const t of allTextures) t.dispose()
      for (const m of allMaterials) m.dispose()
    },
  }
}
