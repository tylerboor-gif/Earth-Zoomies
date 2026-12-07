import {
  BoundingSphere, Cartesian3, ComponentDatatype, Geometry, GeometryAttribute,
  GeometryInstance, Material, MaterialAppearance, Matrix4, Primitive, PrimitiveType, Transforms,
} from 'cesium'

export const BABYLON_PORTAL = Object.freeze({
  latitude: 32.5421,
  longitude: 44.4210,
  heading: Math.PI,
  pitch: 24 * Math.PI / 180,
  radiusX: 52,
  radiusY: 36,
  range: 2400,
  heightAboveGround: 170,
})

const quadScale = 1.32

function randomSequence() {
  let seed = 27136
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 0x100000000
  }
}

function polygon(ctx, color, points) {
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.moveTo(...points[0])
  for (const point of points.slice(1)) ctx.lineTo(...point)
  ctx.closePath()
  ctx.fill()
}

function foliage(ctx, random, left, right, y, count, colors) {
  for (let i = 0; i < count; i++) {
    const x = left + random() * (right - left)
    const top = y - random() * 16
    const radius = 4 + random() * 10
    ctx.fillStyle = colors[Math.floor(random() * colors.length)]
    ctx.beginPath()
    ctx.ellipse(x, top, radius, radius * (0.7 + random() * 0.5), 0, 0, Math.PI * 2)
    ctx.fill()
  }
}

function palm(ctx, x, y, size, dark, light) {
  const topX = x + size * 0.18
  const topY = y - size
  ctx.strokeStyle = '#493f31'
  ctx.lineWidth = Math.max(2, size * 0.055)
  ctx.beginPath()
  ctx.moveTo(x, y)
  ctx.quadraticCurveTo(x - size * 0.04, y - size * 0.53, topX, topY)
  ctx.stroke()
  for (let i = 0; i < 9; i++) {
    const phase = (i - 4) / 4
    const tipX = topX + phase * size * 0.72
    const tipY = topY - size * 0.34 + Math.abs(phase) * size * 0.54
    ctx.fillStyle = i % 3 ? dark : light
    ctx.beginPath()
    ctx.moveTo(topX, topY)
    ctx.quadraticCurveTo((topX + tipX) / 2, tipY - size * 0.22, tipX, tipY)
    ctx.quadraticCurveTo((topX + tipX) / 2, tipY - size * 0.07, topX, topY + size * 0.05)
    ctx.fill()
  }
}

function terrace(ctx, random, left, top, width, height, cascade) {
  const right = left + width
  const depth = 31 + width * 0.049
  const wall = ctx.createLinearGradient(left, top, right, top + height)
  wall.addColorStop(0, '#9d6545')
  wall.addColorStop(0.55, '#d9a26a')
  wall.addColorStop(1, '#be8754')
  polygon(ctx, '#825447', [[right, top], [right + depth, top - 35], [right + depth, top + height - 36], [right, top + height]])
  polygon(ctx, '#e4ad6e', [[left, top], [left + depth, top - 35], [right + depth, top - 35], [right, top]])
  ctx.fillStyle = wall
  ctx.fillRect(left, top, width, height)

  const bays = Math.max(4, Math.floor(width / 61))
  const spacing = width / bays
  ctx.lineWidth = Math.max(2, height * 0.075)
  for (let i = 0; i < bays; i++) {
    const x = left + spacing * (i + 0.5)
    const radius = Math.min(spacing * 0.29, height * 0.28)
    const spring = top + height * 0.53
    ctx.beginPath()
    ctx.moveTo(x - radius, top + height * 0.86)
    ctx.lineTo(x - radius, spring)
    ctx.quadraticCurveTo(x, spring - radius * 1.37, x + radius, spring)
    ctx.lineTo(x + radius, top + height * 0.86)
    ctx.closePath()
    ctx.fillStyle = i % 3 === 1 ? '#654c3b' : '#7b503e'
    ctx.fill()
    ctx.strokeStyle = 'rgba(252,207,140,.48)'
    ctx.stroke()
  }
  ctx.strokeStyle = 'rgba(99,58,44,.30)'
  ctx.lineWidth = 1.4
  for (let y = top + 13; y < top + height - 5; y += 13) {
    ctx.beginPath()
    ctx.moveTo(left + 1, y)
    ctx.lineTo(right - 1, y)
    ctx.stroke()
  }

  ctx.fillStyle = '#f0b877'
  ctx.fillRect(left - 3, top - 1, width + 7, 5)
  foliage(ctx, random, left + 5, right + 2, top - 5, Math.ceil(width / 9), ['#254e3f', '#48764b', '#65874d', '#7e9c48'])
  ctx.strokeStyle = 'rgba(50,99,60,.58)'
  ctx.lineWidth = 2.8
  for (let i = 0; i < width / 19; i++) {
    const x = left + random() * width
    ctx.beginPath()
    ctx.moveTo(x, top - 5)
    ctx.bezierCurveTo(x + 4, top + 10, x - 5, top + 12, x - 4, top + 10 + random() * height * 0.46)
    ctx.stroke()
  }
  const waterfall = ctx.createLinearGradient(cascade - 8, top, cascade + 8, top + height)
  waterfall.addColorStop(0, 'rgba(222,255,226,.95)')
  waterfall.addColorStop(0.45, 'rgba(118,218,192,.96)')
  waterfall.addColorStop(1, 'rgba(190,232,206,.70)')
  polygon(ctx, '#4e7f69', [[cascade - 13, top - 10], [cascade + 13, top - 10], [cascade + 10, top + height], [cascade - 9, top + height]])
  polygon(ctx, waterfall, [[cascade - 4, top - 11], [cascade + 8, top - 11], [cascade + 13, top + height], [cascade - 7, top + height]])
  ctx.fillStyle = 'rgba(216,242,217,.68)'
  ctx.fillRect(cascade - 11, top + height - 4, 28, 3)
}

// An interpretive illustration of the legendary gardens, drawn for this portal.
function gardenPanorama() {
  const canvas = document.createElement('canvas')
  canvas.width = 1024
  canvas.height = 768
  const ctx = canvas.getContext('2d')
  const random = randomSequence()
  const sky = ctx.createLinearGradient(0, 0, 0, 565)
  sky.addColorStop(0, '#355e73')
  sky.addColorStop(0.37, '#749797')
  sky.addColorStop(0.69, '#e3ba7b')
  sky.addColorStop(1, '#f1b67a')
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, canvas.width, canvas.height)

  const sun = ctx.createRadialGradient(685, 231, 23, 685, 231, 215)
  sun.addColorStop(0, '#fff0ad')
  sun.addColorStop(0.36, 'rgba(255,220,141,.72)')
  sun.addColorStop(1, 'rgba(248,213,142,0)')
  ctx.fillStyle = sun
  ctx.fillRect(445, 0, 480, 480)
  ctx.fillStyle = 'rgba(255,239,180,.89)'
  ctx.beginPath()
  ctx.arc(685, 231, 29, 0, Math.PI * 2)
  ctx.fill()

  for (let i = 0; i < 56; i++) {
    const x = random() * canvas.width
    const y = 86 + random() * 303
    const radius = 23 + random() * 105
    ctx.save()
    ctx.translate(x, y)
    ctx.scale(1, 0.14 + random() * 0.15)
    const mist = ctx.createRadialGradient(0, 0, 0, 0, 0, radius)
    mist.addColorStop(0, 'rgba(255,220,166,.23)')
    mist.addColorStop(1, 'rgba(255,220,166,0)')
    ctx.fillStyle = mist
    ctx.fillRect(-radius, -radius, radius * 2, radius * 2)
    ctx.restore()
  }
  polygon(ctx, '#829186', [[0, 414], [121, 375], [239, 412], [395, 340], [483, 385], [622, 354], [743, 393], [896, 355], [1024, 397], [1024, 608], [0, 608]])
  polygon(ctx, '#8d9274', [[0, 445], [138, 416], [231, 448], [368, 410], [480, 455], [686, 401], [781, 427], [1024, 405], [1024, 628], [0, 628]])

  for (let i = 0; i < 41; i++) {
    const x = i * 26 + random() * 20
    const y = 418 + random() * 49
    const width = 15 + random() * 33
    const height = 20 + random() * 52
    ctx.fillStyle = ['#a48d69', '#ac946d', '#9b8a65', '#b59770'][i % 4]
    ctx.fillRect(x, y, width, height)
    ctx.fillRect(x + 3, y - 6, width - 6, 6)
    for (let j = 6; j < width - 3; j += 10) {
      ctx.fillStyle = 'rgba(92,84,63,.46)'
      ctx.fillRect(x + j, y + 12, 3, height * 0.5)
    }
  }

  const river = ctx.createLinearGradient(0, 500, 0, 768)
  river.addColorStop(0, '#5b806b')
  river.addColorStop(0.42, '#477c75')
  river.addColorStop(1, '#244e55')
  polygon(ctx, river, [[0, 535], [1024, 525], [1024, 768], [0, 768]])
  for (let i = 0; i < 105; i++) {
    const waveY = 590 + random() * 176
    const waveX = random() * canvas.width
    ctx.fillStyle = i % 3 ? 'rgba(224,194,131,.18)' : 'rgba(163,213,189,.26)'
    ctx.fillRect(waveX, waveY, 7 + random() * 48, 0.7 + random() * 1.7)
  }

  const tiers = [
    [148, 540, 656, 89, 686], [205, 473, 544, 75, 638], [269, 410, 429, 70, 592],
    [321, 354, 323, 65, 548], [379, 304, 214, 58, 530], [431, 260, 122, 51, 522],
  ]
  for (const tier of tiers) terrace(ctx, random, ...tier)
  // Planting hangs over each stone lip and frames the stepped watercourse.
  const hangingLeaves = ['#305a42', '#48774a', '#658b4a', '#75944b', '#90a358']
  for (const [left, y, width, , cascade] of tiers) {
    for (const [start, end] of [[left + 7, cascade - 15], [cascade + 17, left + width - 5]]) {
      foliage(ctx, random, start, end, y + 2, Math.ceil((end - start) / 7), hangingLeaves)
      for (let x = start + 9; x < end; x += 19 + random() * 12) {
        const length = 6 + random() * 20
        const lean = random() * 15 - 7.5
        ctx.fillStyle = hangingLeaves[Math.floor(random() * hangingLeaves.length)]
        ctx.beginPath()
        ctx.moveTo(x - 4, y - 2)
        ctx.bezierCurveTo(x - 6, y + length * 0.38, x + lean - 5, y + length, x + lean, y + length)
        ctx.bezierCurveTo(x + lean + 4, y + length * 0.74, x + 3, y + 4, x + 4, y - 2)
        ctx.fill()
      }
    }
  }

  for (const [x, y, size] of [[164, 552, 117], [244, 473, 80], [291, 412, 67], [352, 358, 63], [392, 306, 62],
    [460, 260, 55], [557, 260, 56], [633, 354, 60], [710, 411, 77], [780, 515, 91], [852, 591, 124]]) {
    palm(ctx, x, y, size, '#2c5c42', '#698a47')
  }
  foliage(ctx, random, 0, 164, 687, 62, ['#193f38', '#265446', '#35644b', '#52744b'])
  foliage(ctx, random, 842, 1024, 678, 65, ['#193f38', '#275446', '#386b4a', '#658353'])
  palm(ctx, 145, 743, 199, '#173f37', '#386b4b')
  palm(ctx, 882, 736, 165, '#234c39', '#4b744a')

  for (let i = 0; i < 8600; i++) {
    ctx.fillStyle = i % 3 ? 'rgba(247,225,173,.09)' : 'rgba(32,45,43,.09)'
    ctx.fillRect(random() * 1024, random() * 768, 0.55 + random() * 1.5, 0.6 + random() * 1.1)
  }
  return canvas
}

const portalSource = `
float band(float radius, float center, float width) {
    float distanceToBand = (radius - center) / width;
    return exp(-distanceToBand * distanceToBand);
}
czm_material czm_getMaterial(czm_materialInput inputValue) {
    vec2 point = (inputValue.st * 2.0 - 1.0) * 1.32;
    float angle = atan(point.y, point.x + 0.000001);
    float radius = length(point);
    float breath = 0.012 * sin(angle * 7.0 + phase * 1.8) + 0.008 * sin(angle * 13.0 - phase * 2.2);
    float warped = radius + breath;
    float interior = 1.0 - smoothstep(0.91, 0.986, warped);
    float refraction = smoothstep(0.45, 0.98, radius) * 0.025;
    vec2 ripples = vec2(cos(point.y * 17.0 + phase * 2.2 + point.x * 2.0), sin(point.x * 15.0 - phase * 1.8));
    vec2 view = clamp(0.5 + point * vec2(0.50, 0.47) + ripples * refraction, vec2(0.0), vec2(1.0));
    vec3 gardens = texture(gardenMap, view).rgb;
    vec3 amber = vec3(1.0, 0.67, 0.27);
    vec3 mineral = vec3(0.40, 0.94, 0.82);
    float iridescence = 0.5 + 0.5 * sin(angle * 3.0 + phase * 0.72);
    vec3 energy = mix(mineral, amber, iridescence);
    float broad = band(warped, 1.005, 0.059);
    float ring = band(warped, 0.986, 0.011);
    float filament = band(warped + sin(angle * 12.0 + phase * 1.32) * 0.014, 1.046, 0.007);
    float arcs = 0.38 + 0.62 * pow(0.5 + 0.5 * cos(angle * 5.0 - phase * 0.84), 3.0);
    float dust = pow(max(0.0, cos(angle * 24.0 - phase * 0.8)), 20.0)
        * band(radius, 1.113 + 0.025 * sin(angle * 9.0 + phase), 0.007);
    float shine = broad * 0.32 + ring * 1.06 + filament * arcs * 0.75 + dust * 0.82;
    vec3 haze = energy * (0.06 + 0.12 * sin(phase + radius * 13.0) * smoothstep(0.57, 0.97, radius));
    vec3 litGarden = clamp(gardens * vec3(1.04, 1.08, 1.045) + haze, 0.0, 1.0);
    vec3 light = mix(energy, vec3(1.0, 0.979, 0.82), min(1.0, ring * 0.9 + dust * 0.75));
    czm_material material = czm_getDefaultMaterial(inputValue);
    material.diffuse = mix(light * 0.78, litGarden, interior) + light * shine * 0.35;
    material.alpha = clamp(interior * 0.94 + shine * 0.9, 0.0, 1.0);
    return material;
}`

function portalGeometry({ heading, pitch, radiusX, radiusY }) {
  const sinHeading = Math.sin(heading)
  const cosHeading = Math.cos(heading)
  const sinPitch = Math.sin(pitch)
  const cosPitch = Math.cos(pitch)
  const right = [-cosHeading, sinHeading, 0]
  const up = [-sinHeading * sinPitch, -cosHeading * sinPitch, cosPitch]
  const normal = [sinHeading * cosPitch, cosHeading * cosPitch, sinPitch]
  const positions = new Float64Array([[-1, -1], [1, -1], [1, 1], [-1, 1]].flatMap(([x, y]) =>
    right.map((value, axis) => quadScale * (x * radiusX * value + y * radiusY * up[axis]))))
  return new Geometry({
    attributes: {
      position: new GeometryAttribute({ componentDatatype: ComponentDatatype.DOUBLE, componentsPerAttribute: 3, values: positions }),
      normal: new GeometryAttribute({ componentDatatype: ComponentDatatype.FLOAT, componentsPerAttribute: 3, values: new Float32Array([...normal, ...normal, ...normal, ...normal]) }),
      st: new GeometryAttribute({ componentDatatype: ComponentDatatype.FLOAT, componentsPerAttribute: 2, values: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]) }),
    },
    indices: new Uint16Array([0, 1, 2, 0, 2, 3]),
    primitiveType: PrimitiveType.TRIANGLES,
    boundingSphere: BoundingSphere.fromVertices(positions),
  })
}

export function createBabylonPortal(scene, options = {}) {
  const config = { ...BABYLON_PORTAL, ...options }
  const anchor = new Cartesian3()
  const frame = new Matrix4()
  const metresPerLongitude = 111195 * Math.cos(config.latitude * Math.PI / 180)
  let primitive
  let material
  let picture
  let renderAltitude

  function remove() {
    if (!primitive) return
    scene.primitives.remove(primitive)
    material.destroy()
    primitive = undefined
    material = undefined
    renderAltitude = undefined
    scene.requestRender()
  }

  return {
    update({ lat, lon, altitude, ground, time = 0, portalAltitude, sceneAltitudeOffset = 0 }) {
      const center = portalAltitude ?? config.altitude ?? ground + config.heightAboveGround
      const distance = Math.hypot((lat - config.latitude) * 111195, (lon - config.longitude) * metresPerLongitude, altitude - center)
      if (!Number.isFinite(distance) || distance > config.range) {
        remove()
        return
      }

      const nextAltitude = center + sceneAltitudeOffset
      if (nextAltitude !== renderAltitude) {
        Cartesian3.fromDegrees(config.longitude, config.latitude, nextAltitude, undefined, anchor)
        Transforms.eastNorthUpToFixedFrame(anchor, undefined, frame)
        if (primitive) Matrix4.clone(frame, primitive.modelMatrix)
        renderAltitude = nextAltitude
      }

      if (!primitive) {
        picture ??= gardenPanorama()
        material = new Material({ translucent: true, fabric: { uniforms: { gardenMap: picture, phase: 0 }, source: portalSource } })
        primitive = scene.primitives.add(new Primitive({
          geometryInstances: new GeometryInstance({ geometry: portalGeometry(config) }), modelMatrix: frame,
          appearance: new MaterialAppearance({ material, flat: true, closed: false, faceForward: false, translucent: true }),
          allowPicking: false, asynchronous: false, compressVertices: false,
        }))
      }
      material.uniforms.phase = Number.isFinite(time) ? time % 4096 : 0
      scene.requestRender()
    },
    destroy() {
      remove()
      picture = undefined
    },
  }
}
