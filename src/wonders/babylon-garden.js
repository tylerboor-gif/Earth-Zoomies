import * as THREE from 'three'
import { TERRACES } from './babylon-layout.js'

const TAU = Math.PI * 2
const STONE_SUN = '#e2b47a'
const PLANTS = ['#6f8839', '#586b36', '#80964a', '#456834', '#98a353']

function random(seed = 1728) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
}

function masonry(color, style, roughness = .88) {
  const material = new THREE.MeshStandardMaterial({ color, roughness })
  material.customProgramCacheKey = () => `babylon masonry ${style}`
  material.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 gardenPosition;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec4 gardenPoint = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          gardenPoint = instanceMatrix * gardenPoint;
        #endif
        gardenPosition = (modelMatrix * gardenPoint).xyz;
      `)
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 gardenPosition;
      float masonryNoise(vec2 p) { return fract(91.345 * fract(dot(p, vec2(.07213,.00591)))); }
    `).replace('#include <color_fragment>', `#include <color_fragment>
      vec3 axis = abs(normalize(cross(dFdx(gardenPosition), dFdy(gardenPosition))));
      vec2 coordinates = axis.y > .60 ? gardenPosition.xz :
        axis.x > axis.z ? gardenPosition.zy : gardenPosition.xy;
      float course = ${style === 'glaze' ? '.41' : style === 'floor' ? '1.76' : '.56'};
      float width = ${style === 'glaze' ? '.41' : style === 'floor' ? '2.12' : '1.23'};
      vec2 masonryUv = coordinates / vec2(width, course);
      masonryUv.x += mod(floor(masonryUv.y), 2.) * ${style === 'wall' ? '.5' : '0.'};
      vec2 joint = min(fract(masonryUv), 1. - fract(masonryUv));
      vec2 edge = fwidth(masonryUv);
      float seam = smoothstep(.005, .024 + edge.x, joint.x) * smoothstep(.006, .032 + edge.y, joint.y);
      float grit = masonryNoise(floor(coordinates * 28.));
      float weather = masonryNoise(floor(masonryUv));
      float textureFade = 1. - smoothstep(.08, .35, 28. * max(fwidth(coordinates).x, fwidth(coordinates).y));
      float block = ${style === 'glaze' ? '.86 + .19 * weather' : '.84 + .21 * weather'};
      float stain = sin(coordinates.x * 1.92 + sin(coordinates.y * 2.13))
        * cos(coordinates.y * 1.17 - sin(coordinates.x * 1.01));
      diffuseColor.rgb *= block * mix(${style === 'glaze' ? '.63' : '.77'}, 1., seam)
        * (1. + (grit - .45) * .14 * textureFade + ${style === 'glaze' ? '.031' : '.070'} * stain);
    `)
  }
  return material
}

function archVoid(width, height, radius, spring, depth) {
  const path = new THREE.Shape()
  path.moveTo(-width / 2, 0)
  path.lineTo(-radius, 0)
  path.lineTo(-radius, spring)
  path.absarc(0, spring, radius, Math.PI, 0, true)
  path.lineTo(radius, 0)
  path.lineTo(width / 2, 0)
  path.lineTo(width / 2, height)
  path.lineTo(-width / 2, height)
  path.closePath()
  return new THREE.ExtrudeGeometry(path, { depth, bevelEnabled: false, curveSegments: 18 })
}

function archBands(inner, width, spring, depth) {
  const sections = []
  const outer = inner + width
  for (let i = 0; i < 13; i++) {
    const a = Math.PI * i / 13 + .019
    const b = Math.PI * (i + 1) / 13 - .019
    const shape = new THREE.Shape()
    shape.moveTo(Math.cos(a) * inner, spring + Math.sin(a) * inner)
    shape.lineTo(Math.cos(a) * outer, spring + Math.sin(a) * outer)
    shape.absarc(0, spring, outer, a, b, false)
    shape.lineTo(Math.cos(b) * inner, spring + Math.sin(b) * inner)
    shape.absarc(0, spring, inner, b, a, true)
    shape.closePath()
    sections.push(shape)
  }
  return new THREE.ExtrudeGeometry(sections, { depth, bevelEnabled: false, curveSegments: 3 })
}

function palmGeometry() {
  const positions = []
  const colors = []
  const trunkA = new THREE.Color('#b48d56')
  const trunkB = new THREE.Color('#695133')
  const leaf = [new THREE.Color('#294e32'), new THREE.Color('#729c4d'), new THREE.Color('#a9a654')]
  const pos = (point, color) => {
    positions.push(point.x, point.y, point.z)
    colors.push(color.r, color.g, color.b)
  }
  const center = t => new THREE.Vector3(.65 * t ** 2, 6.8 * t, .36 * Math.sin(t * 2.35))
  const ring = (t, angle) => {
    const radius = (.27 - .125 * t) * (1 + .11 * Math.sin(88 * t))
    return center(t).add(new THREE.Vector3(Math.cos(angle) * radius, 0, Math.sin(angle) * radius))
  }
  for (let j = 0; j < 19; j++) {
    const a = j / 19
    const b = (j + 1) / 19
    for (let i = 0; i < 8; i++) {
      const rad1 = TAU * i / 8
      const rad2 = TAU * (i + 1) / 8
      const color = (j % 4 === 0 ? trunkB : trunkA).clone().multiplyScalar(.87 + .17 * Math.sin(rad1 + 1.2))
      const p = ring(a, rad1), q = ring(b, rad1), r = ring(b, rad2), s = ring(a, rad2)
      pos(p, color); pos(q, color); pos(r, color)
      pos(p, color); pos(r, color); pos(s, color)
    }
  }
  for (let f = 0; f < 12; f++) {
    const phi = f * 2.39996
    const along = new THREE.Vector3(Math.cos(phi), 0, Math.sin(phi))
    const across = new THREE.Vector3(-Math.sin(phi), 0, Math.cos(phi))
    const amount = f < 7 ? 3.45 + .52 * Math.sin(f * 1.9) : 2.49 + .22 * Math.sin(f)
    const lift = f < 7 ? .85 : 1.47
    const spine = t => center(1).addScaledVector(along, t * amount)
      .add(new THREE.Vector3(0, lift * Math.sin(t * 2.55) - t ** 2.55 * (f < 7 ? 1.16 : .42), 0))
    for (let s = 1; s < 14; s++) {
      const t = .10 + s * .059
      const a = spine(t)
      const b = spine(t + .035)
      const envelope = Math.sin(t ** .77 * Math.PI) * (f < 7 ? 1.06 : .82)
      for (const side of [-1, 1]) {
        const pointed = a.clone().addScaledVector(along, .36 + t * .31).addScaledVector(across, side * envelope)
        pointed.y -= .12 + .28 * t
        const shoulder = a.clone().lerp(pointed, .47).addScaledVector(along, .052)
        shoulder.y += .056
        const dark = leaf[(f + s) % 3].clone().multiplyScalar(.91)
        const light = dark.clone().multiplyScalar(1.36)
        pos(a, light); pos(b, dark); pos(shoulder, light)
        pos(shoulder, light); pos(b, dark); pos(pointed, dark)
      }
    }
  }
  const mesh = new THREE.BufferGeometry()
  mesh.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  mesh.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  mesh.computeVertexNormals()
  return mesh
}

function vineGeometry(length, seed) {
  const randomize = random(seed)
  const positions = [], colors = []
  const colorsByLeaf = ['#3b5d30', '#5c7837', '#677e3b', '#879147', '#445d2b'].map(color => new THREE.Color(color))
  for (let j = 0; j < 64; j++) {
    const t = (j + randomize()) / 64
    const angle = j * 2.39996
    const radius = .26 + randomize() * .21
    const x = Math.sin(t * 12 + seed) * .31 + Math.cos(angle) * .14
    const y = -length * t
    const z = Math.sin(angle) * .24
    const color = colorsByLeaf[j % colorsByLeaf.length]
    const tips = [[x, y + radius * .24, z], [x - radius * .56, y - radius * .24, z + .071],
      [x + .13 * Math.sin(angle), y - radius, z + radius * .62],
      [x + radius * .66, y - radius * .15, z + .047]]
    for (const i of [0, 1, 2, 2, 3, 0]) {
      positions.push(...tips[i])
      colors.push(color.r, color.g, color.b)
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  geo.computeVertexNormals()
  return geo
}

const waterVertex = `
varying vec2 uvWater;
varying vec3 waterWorld;
void main() {
  uvWater = uv;
  vec4 p = modelMatrix * vec4(position,1.0);
  waterWorld = p.xyz;
  gl_Position = projectionMatrix * viewMatrix * p;
}`
const channelFragment = `
uniform float time;
varying vec2 uvWater;
varying vec3 waterWorld;
void main() {
  vec2 p = waterWorld.xz;
  float a = sin(dot(p,vec2(3.21,.89))+time*2.9);
  float b = sin(dot(p,vec2(-.79,4.75))-time*2.0);
  float c = sin(dot(p,vec2(5.60,-1.89))+time*1.2);
  vec3 normal = normalize(vec3((a + c * .32) * .12,1.,(b + c * .28) * .13));
  vec3 v = normalize(cameraPosition - waterWorld);
  float fresnel = pow(1.0-max(.0,dot(v,normal)),3.1);
  float glint = pow(max(0.,dot(normalize(vec3(-.68,.61,.42)+v),normal)),49.);
  float sunRibs = smoothstep(.64,.90,sin(a * 2.4+b*1.68+sin(p.x*8.3))*.5+.5);
  vec3 base = mix(vec3(.018,.21,.197),vec3(.32,.56,.58),.15+fresnel*.62);
  base += vec3(.043,.092,.098)*sunRibs + vec3(.73,.54,.29)*glint*.55;
  gl_FragColor = vec4(base,1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`
const fallFragment = `
uniform float time;
varying vec2 uvWater;
void main() {
  vec2 p = uvWater;
  float strands = sin(p.x*103.+sin(p.y*9.3+time*1.74)*3.2)*.5+.5;
  float falling = sin(p.y*62.0+time*14.7+sin(p.x*41.))* .5 + .5;
  float ripple = sin(p.y*13.1+time*4.2+p.x*5.4)*.5+.5;
  vec3 color = mix(vec3(.095,.37,.42),vec3(.70,.88,.87),.28 + .43*strands + .16*falling);
  float edge = smoothstep(0.,.15,p.x) * (1.-smoothstep(.83,1.,p.x));
  gl_FragColor = vec4(color,edge*(.57+.19*ripple));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`

export function createBabylonGarden(scene, { quality = 'balanced' } = {}) {
  const world = new THREE.Group()
  world.name = 'Babylon Hanging Gardens'
  scene.add(world)
  const resources = new Set()
  const save = resource => { resources.add(resource); return resource }
  const seed = random()
  const low = quality === 'low'
  const batches = new Map()
  const cube = save(new THREE.BoxGeometry(1, 1, 1))
  const ball = save(new THREE.IcosahedronGeometry(1, 1))
  const disc = save(new THREE.CylinderGeometry(1, 1, .22, 16))
  const branch = save(new THREE.CylinderGeometry(.45, 1, 1, 7))
  const palm = save(palmGeometry())
  const vineShapes = [2.4, 3.4, 4.6].map((length, i) => save(vineGeometry(length, 84 + i * 13)))
  const wall = save(masonry('#d8aa70', 'wall'))
  const trim = save(masonry(STONE_SUN, 'floor'))
  const inset = save(masonry('#97704f', 'wall'))
  const tile = save(masonry('#145382', 'glaze', .49))
  const lapis = save(masonry('#267896', 'glaze', .47))
  const gold = save(new THREE.MeshStandardMaterial({ color: '#c18b43', metalness: .28, roughness: .52 }))
  const earth = save(new THREE.MeshStandardMaterial({ color: '#5a4d35', roughness: 1 }))
  const leaf = save(new THREE.MeshStandardMaterial({ color: '#ececd7', roughness: .93 }))
  const bloom = save(new THREE.MeshStandardMaterial({ color: '#f4a351', roughness: .74 }))
  const rose = save(new THREE.MeshStandardMaterial({ color: '#b35a69', roughness: .73 }))
  const stem = save(new THREE.MeshStandardMaterial({ color: '#645239', roughness: .91 }))
  const palmMat = save(new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: .87 }))
  const vineMat = save(new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: .92 }))
  const daylight = { value: 0 }
  const water = save(new THREE.ShaderMaterial({ vertexShader: waterVertex, fragmentShader: channelFragment,
    uniforms: { time: daylight }, side: THREE.DoubleSide }))
  const cascade = save(new THREE.ShaderMaterial({ vertexShader: waterVertex, fragmentShader: fallFragment,
    uniforms: { time: daylight }, transparent: true, depthWrite: false, side: THREE.DoubleSide }))
  const lampGlow = save(new THREE.MeshBasicMaterial({ color: '#ffcf76' }))

  function add(geometry, material, x, y, z, sx = 1, sy = 1, sz = 1, ry = 0, tint, rx = 0, rz = 0) {
    const key = `${geometry.id}/${material.id}`
    if (!batches.has(key)) batches.set(key, { geometry, material, elements: [] })
    batches.get(key).elements.push({ x, y, z, sx, sy, sz, rx, ry, rz, tint })
  }
  const box = (material, x, y, z, width, height, depth, rot = 0, tint) =>
    add(cube, material, x, y, z, width, height, depth, rot, tint)

  function rosette(x, y, z, radius, face = 0) {
    add(disc, tile, x, y, z, radius * 1.08, .42, radius * 1.08, face, undefined, Math.PI / 2)
    add(disc, gold, x, y, z + .055, radius * .86, .45, radius * .86, face, undefined, Math.PI / 2)
    add(disc, lapis, x, y, z + .11, radius * .66, .48, radius * .66, face, undefined, Math.PI / 2)
    for (let i = 0; i < 8; i++) {
      const angle = i * TAU / 8
      add(ball, gold, x + Math.cos(angle) * radius * .42, y + Math.sin(angle) * radius * .42,
        z + .18, radius * .11, radius * .15, .067, 0)
    }
  }

  function pool(x, floor, z, width, length) {
    box(inset, x, floor + .08, z, width + .72, .20, length + .72)
    const edges = [[-width / 2 - .18, 0, .36, length + .65], [width / 2 + .18, 0, .36, length + .65],
      [0, -length / 2 - .18, width, .36], [0, length / 2 + .18, width, .36]]
    for (const [dx, dz, w, d] of edges) {
      box(tile, x + dx, floor + .21, z + dz, w, .42, d)
      box(trim, x + dx, floor + .43, z + dz, w + .09, .11, d + .09)
    }
    const geo = save(new THREE.PlaneGeometry(width, length))
    const surface = new THREE.Mesh(geo, water)
    surface.position.set(x, floor + .23, z)
    surface.rotation.x = -Math.PI / 2
    world.add(surface)
  }

  function waterfall(x, lower, upper, front, width) {
    const run = .75
    const rise = upper - lower
    pool(x, lower, front + 3.18, width + 3.12, 5.30)
    box(tile, x, upper + .12, front + .19, width + .38, .57, .94)
    box(trim, x, upper + .44, front + .12, width + .54, .13, .96)
    const geo = save(new THREE.PlaneGeometry(width, Math.hypot(rise, run), 1, 1))
    const veil = new THREE.Mesh(geo, cascade)
    veil.position.set(x, lower + rise * .5 + .18, front + .53 + run * .5)
    veil.rotation.x = -Math.atan2(run, rise)
    veil.renderOrder = 2
    world.add(veil)
    for (const side of [-1, 1]) {
      box(lapis, x + side * (width / 2 + .28), lower + rise * .5, front + .15, .25, rise, .35)
      box(gold, x + side * (width / 2 + .48), upper + .23, front + .19, .11, .53, .81)
    }
  }

  function gardenBed(x, floor, z, width, depth, withTree = true) {
    box(inset, x, floor + .12, z, width, .25, depth)
    box(earth, x, floor + .26, z, width - .44, .105, depth - .43)
    for (const side of [-1, 1]) {
      box(trim, x + side * (width * .5 - .12), floor + .26, z, .24, .17, depth)
      box(trim, x, floor + .26, z + side * (depth * .5 - .12), width - .43, .17, .24)
    }
    const number = low ? 7 : 13
    for (let i = 0; i < number; i++) {
      const dx = (seed() - .5) * (width - .65)
      const dz = (seed() - .5) * (depth - .57)
      const shrub = .27 + seed() * .31
      const tint = PLANTS[Math.floor(seed() * PLANTS.length)]
      add(ball, leaf, x + dx, floor + .34 + shrub * .23, z + dz, shrub * 1.45, shrub * .68, shrub * 1.21, seed() * TAU, tint)
      if (i % 3 === 0) {
        add(ball, i % 2 ? bloom : rose, x + dx + .05, floor + .59 + shrub * .21, z + dz,
          .13 + seed() * .09, .13 + seed() * .045, .15 + seed() * .04)
      }
    }
    if (withTree) {
      const stature = .70 + seed() * .39
      add(palm, palmMat, x, floor + .30, z, stature, stature, stature, seed() * TAU)
    }
  }

  function cypress(x, floor, z, height) {
    box(stem, x, floor + height * .35, z, .25, height * .7, .25)
    for (let i = 0; i < 4; i++) {
      const width = height * (.19 - .029 * i)
      add(ball, leaf, x + Math.sin(i * 1.8) * .11, floor + height * (.32 + .15 * i), z,
        width, height * .24, width * .87, i, PLANTS[i % PLANTS.length])
    }
  }

  function greenwood(x, floor, z, height, plant) {
    add(branch, stem, x, floor + height * .33, z,
      height * .042, height * .68, height * .045, seed() * TAU, undefined, -.07, .10)
    const cultivar = PLANTS[plant % PLANTS.length]
    add(ball, leaf, x + .078, floor + height * .79, z, height * .45,
      height * .33, height * .41, seed() * TAU, cultivar)
    for (let i = 0; i < 4; i++) {
      const phi = i * TAU / 4 + plant
      const cx = x + height * .23 * Math.cos(phi)
      const cz = z + height * .22 * Math.sin(phi)
      add(ball, leaf, cx, floor + height * (.64 + seed() * .20), cz,
        height * (.24 + seed() * .07), height * .26, height * .25, phi,
        PLANTS[(plant + i) % PLANTS.length])
      if (i % 2 === 0) {
        add(ball, plant % 2 ? bloom : rose, cx, floor + height * .61, cz - height * .15,
          .12, .115, .125)
      }
    }
  }

  function lantern(x, floor, z, tall = 1.0) {
    box(inset, x, floor + .17, z, .92, .33, .94)
    box(trim, x, floor + .70 * tall, z, .48, 1.34 * tall, .48)
    box(gold, x, floor + 1.38 * tall, z, .73, .14, .72)
    add(ball, lampGlow, x, floor + 1.56 * tall, z, .17, .28, .16)
  }

  for (const [i, terrace] of TERRACES.entries()) {
    const lower = TERRACES[i - 1]?.y ?? 0
    const { width, depth, z, y, stairWidth, stairRun } = terrace
    const front = z + depth / 2
    const rise = y - lower
    const cavity = i === 0 ? 2.72 : 2.03
    const cap = .24
    box(wall, 0, lower + (rise - cap) / 2, z - cavity / 2, width, rise - cap, depth - cavity)
    box(trim, 0, y - cap / 2, z, width + .19, cap, depth + .15)
    box(inset, 0, lower + .31, front - .12, width + .28, .53, .33)
    box(wall, 0, lower + (rise - cap) / 2, front - cavity * .5, stairWidth + .82, rise - cap, cavity)

    const wingWidth = (width - stairWidth - .82) / 2
    const count = i === 0 ? 8 : i === 1 ? 6 : i === 2 ? 4 : 3
    const bay = wingWidth / count
    const radius = bay * .306
    const spring = rise * .44
    const cutHeight = rise - cap
    const arch = save(archVoid(bay, cutHeight, radius, spring, cavity))
    const voussoirs = save(archBands(radius, .39, spring, .31))
    for (const side of [-1, 1]) for (let j = 0; j < count; j++) {
      const x = side * (stairWidth / 2 + .41 + bay * (j + .5))
      add(arch, wall, x, lower, front - cavity, 1, 1, 1)
      add(voussoirs, trim, x, lower, front - .1)
      for (const sign of [-1, 1]) {
        box(trim, x + sign * (radius + .20), lower + spring * .5, front - .02, .39, spring, .43)
        box(trim, x + sign * (radius + .19), lower + .35, front - .014, .57, .63, .52)
        box(lapis, x + sign * (radius + .19), lower + spring - .13, front + .036, .54, .25, .58)
      }
      // The dark inner wall is physically behind the portal's sandstone frame.
      box(inset, x, lower + cutHeight * .39, front - cavity + .06, radius * 2.2, cutHeight * .78, .11)
      if (j % 2 === 0) {
        box(tile, x, lower + .89, front - cavity + .155, radius * .88, 1.76, .12)
        box(gold, x, lower + .88, front - cavity + .227, .074, 1.70, .044)
      }
    }
    for (const side of [-1, 1]) {
      box(inset, side * (width / 2 + .095), y - .62, z, .28, .31, depth)
      box(lapis, side * (width / 2 + .127), y - .45, z, .23, .29, depth)
      box(trim, side * (width / 2 + .16), y - .22, z, .38, .19, depth)
      box(inset, side * (width + stairWidth) / 4, y - .61, front + .17, (width - stairWidth) / 2, .32, .38)
      box(tile, side * (width + stairWidth) / 4, y - .41, front + .19, (width - stairWidth) / 2, .31, .42)
      box(trim, side * (width + stairWidth) / 4, y - .21, front + .26, (width - stairWidth) / 2, .15, .51)
      box(trim, side * (width + stairWidth) / 4, y + .11, front - .42, wingWidth - .24, .24, .95)
      box(earth, side * (width + stairWidth) / 4, y + .235, front - .42, wingWidth - .54, .065, .76)
      const creepers = low ? 6 : 12
      for (let j = 0; j < creepers; j++) {
        const t = (j + .27 + seed() * .47) / creepers
        const x = side * (stairWidth / 2 + 1.1 + (wingWidth - 2.15) * t)
        const variation = Math.floor(seed() * vineShapes.length)
        const size = .49 + seed() * .66
        const offset = seed() * .31
        add(vineShapes[variation], vineMat, x, y + .18, front + .39 + offset, size, size, size, seed() * .6)
        const brush = Math.min(1.55, wingWidth / creepers * .64)
        add(ball, leaf, x - .18, y + .48, front - .17, brush, .57 + .17 * seed(), .94, .25, PLANTS[variation])
        add(ball, leaf, x + .36, y + .41, front - .61, brush * .63, .44, .78, -.33, PLANTS[(variation + 2) % PLANTS.length])
        if (!low) {
          add(vineShapes[(variation + 1) % 3], vineMat, x + .39, y + .18, front + .41,
            size * .86, size * .89, size * .86, seed() * .86)
          if (j % 2 === 0) add(ball, j % 4 === 0 ? rose : bloom, x + .15, y + .77,
            front - .06, .21, .18, .22)
        }
        if (j % 3 === 0) {
          add(vineShapes[(variation + 1) % 3], vineMat, side * (width / 2 + .24), y + .08,
            z + (seed() - .5) * (depth - 2), size, size * 1.15, size, Math.PI / 2)
        }
      }
    }

    // The walkable ramps and these narrow treads share the layout's endpoints.
    const steps = Math.round(rise / .30)
    for (let step = 0; step < steps; step++) {
      const fraction = (step + 1) / steps
      const height = rise * fraction
      const t = (step + .5) / steps
      const stepZ = front + stairRun * (1 - t)
      box(wall, 0, lower + height / 2, stepZ, stairWidth, height, stairRun / steps + .015)
      box(trim, 0, lower + height - .041, stepZ, stairWidth + .09, .091, stairRun / steps + .043)
      for (const side of [-1, 1]) {
        const x = side * (stairWidth / 2 + .40)
        box(wall, x, lower + height / 2 + .09, stepZ, .74, height + .18, stairRun / steps + .021)
        box(step % 4 === 0 ? lapis : trim, x, lower + height + .18, stepZ, .79, .11, stairRun / steps + .036)
      }
    }

    // Beds occupy the exposed front and side gardens, leaving the axis clear.
    for (const side of [-1, 1]) {
      const first = stairWidth / 2 + (width - stairWidth) * .22
      const second = width / 2 - 5.32
      if (i < 3) {
        gardenBed(side * first, y, front - 3.12, 5.1, 3.2, true)
        gardenBed(side * second, y, front - 5.12, 5.5, 3.8, true)
      } else {
        gardenBed(side * 15.8, y, front - 2.8, 4.8, 3.9, true)
      }
      for (let j = 0; j < (i < 2 ? 5 : 3); j++) {
        const tz = front - 14.5 - j * (depth - 20) / 5
        gardenBed(side * (width / 2 - 3.8), y, tz, 4.88, 5.8, j % 2 === 0)
        if (j % 4 === 1) cypress(side * (width / 2 - 3.8), y + .24, tz, 4.2 + seed() * 1.7)
        if (j % 4 === 3) greenwood(side * (width / 2 - 3.8), y + .24, tz, 4.5 + seed() * 1.7, j + i)
      }
      if (i < 3) {
        const x = side * (width * .5 - 8.9)
        const tz = front - 7.25
        gardenBed(x, y, tz, 5.5, 4.4, false)
        greenwood(x, y + .26, tz, 4.31 + seed() * 1.62, i * 2 + Number(side > 0))
      }
      lantern(side * (stairWidth / 2 + 1.17), y, front - 1.44, 1.12)
      rosette(side * (stairWidth / 2 + 1.75), lower + Math.min(2.6, rise * .4), front + .28, .49)
      const fallX = (i === 0 ? .69 : i === 1 ? .53 : i === 2 ? .55 : .58) * width / 2
      waterfall(side * fallX, lower, y, front, i === 0 ? 4.30 : i === 1 ? 3.65 : 2.54)
    }
  }

  const top = TERRACES.at(-1).y
  const shrineZ = -30.5
  const shrineFloor = top
  const gateRadius = 4.12
  const gateSpring = 4.15
  const gate = save(archVoid(22.7, 10.25, gateRadius, gateSpring, 3.35))
  const gateStone = save(archBands(gateRadius, .53, gateSpring, .42))
  add(gate, tile, 0, shrineFloor, shrineZ - 3.25)
  add(gateStone, gold, 0, shrineFloor + .025, shrineZ + .10)
  box(lapis, 0, top + 10.40, shrineZ - 1.51, 23.3, .44, 3.8)
  box(trim, 0, top + 10.73, shrineZ - 1.48, 24.1, .25, 4.12)
  for (let merlon = -6; merlon <= 6; merlon++) {
    box(tile, merlon * 1.69, top + 11.22, shrineZ - 1.46, .91, .82, 3.05)
    box(gold, merlon * 1.69, top + 11.61, shrineZ - 1.46, 1.09, .12, 3.17)
  }
  for (const side of [-1, 1]) {
    box(lapis, side * 9.87, top + 4.48, shrineZ + .10, .72, 8.96, .55)
    box(trim, side * 9.87, top + .27, shrineZ + .18, 1.09, .51, .95)
    box(gold, side * 9.87, top + 8.92, shrineZ + .16, .93, .36, .81)
    box(gold, side * (gateRadius + .25), top + gateSpring / 2, shrineZ + .17, .38, gateSpring, .42)
    for (let j = 0; j < 3; j++) {
      rosette(side * 6.94, top + 2.67 + j * 2.24, shrineZ + .14, .67)
    }
    for (let j = 0; j < 3; j++) {
      const alcoveZ = -20.4 - j * 5.9
      const x = side * 13.87
      box(trim, x, top + 3.14, alcoveZ, .63, 6.18, .69)
      box(wall, x, top + .23, alcoveZ, 1.12, .44, 1.13)
      box(tile, x, top + 5.89, alcoveZ, .87, .62, .92)
      box(trim, x, top + 6.28, alcoveZ, 1.10, .23, 1.09)
    }
    box(lapis, side * 13.87, top + 6.65, -26.3, 1.14, .61, 14.8)
    box(trim, side * 13.87, top + 7.06, -26.3, 1.43, .22, 15.4)
    lantern(side * 5.67, top, shrineZ + 2.2, 1.34)
  }
  box(trim, 0, top + .03, -22.4, 10.3, .055, 13.6)
  box(tile, 0, top + .07, -22.4, 1.15, .022, 13.55)
  pool(0, top, -37.5, 8.8, 4.2)
  for (const side of [-1, 1]) {
    gardenBed(side * 9.70, top, -36.4, 4.4, 5.1, false)
    cypress(side * 9.70, top + .27, -36.4, 5.13)
  }
  box(inset, 0, top + 1.13, -40.1, 12.4, 2.22, .7)
  box(tile, 0, top + 1.43, -39.71, 9.7, 1.35, .13)
  box(trim, 0, top + 2.28, -40.1, 12.64, .21, .94)
  rosette(0, top + 1.44, -39.57, .85)
  for (const side of [-1, 1]) {
    gardenBed(side * 27.2, 0, 45.4, 3.8, 4.4, true)
    gardenBed(side * 15.8, 0, 47.6, 4.7, 5.5, true)
    lantern(side * 11.2, 0, 57.5, 1.38)
  }

  const dummy = new THREE.Object3D()
  const tint = new THREE.Color()
  for (const { geometry, material, elements } of batches.values()) {
    const mesh = new THREE.InstancedMesh(geometry, material, elements.length)
    mesh.receiveShadow = true
    mesh.castShadow = !low
    for (const [i, item] of elements.entries()) {
      dummy.position.set(item.x, item.y, item.z)
      dummy.rotation.set(item.rx, item.ry, item.rz)
      dummy.scale.set(item.sx, item.sy, item.sz)
      dummy.updateMatrix()
      mesh.setMatrixAt(i, dummy.matrix)
      if (item.tint) mesh.setColorAt(i, tint.set(item.tint))
    }
    mesh.computeBoundingSphere()
    world.add(mesh)
  }

  return {
    update(time) { daylight.value = Number.isFinite(time) ? time : 0 },
    dispose() {
      world.removeFromParent()
      world.traverse(object => { if (object.isInstancedMesh) object.dispose() })
      for (const resource of resources) resource.dispose()
      world.clear()
    },
  }
}
