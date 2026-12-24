import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { randomFrom } from './masonry.js'

// Plants and rocks shared by the wonders. Leaves are drawn once into small cut-out textures,
// then bent into real crowns; leaf normals point out of the crown so the light wraps around it.

function paint(width, height, draw) {
  const canvas = document.createElement('canvas')
  canvas.width = width; canvas.height = height
  const ctx = canvas.getContext('2d')
  draw(ctx)
  const t = new THREE.CanvasTexture(canvas)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  // Bleed leaf colour under the transparent area so edges never turn black.
  return t
}

export function palmFrondTexture(dry = false) {
  return paint(256, 1024, ctx => {
    const r = randomFrom(dry ? 9 : 4)
    ctx.fillStyle = dry ? 'rgba(122,98,60,.01)' : 'rgba(84,98,46,.01)'
    ctx.fillRect(0, 0, 256, 1024)
    for (let i = 0; i < 150; i++) {
      const y = 990 - i * 6.3, t = i / 150
      const reach = (dry ? 96 : 118) * Math.sin(Math.min(1, .28 + t * 1.6) * Math.PI / 2) * (t > .8 ? 1 - (t - .8) * 3.4 : 1)
      for (const s of [-1, 1]) {
        const light = dry ? 34 + r() * 22 : 24 + r() * 20
        ctx.strokeStyle = dry ? `hsl(${32 + r() * 10} ${30 + r() * 18}% ${light}%)` : `hsl(${68 + r() * 22} ${26 + r() * 18}% ${light}%)`
        ctx.lineWidth = 3.6 - t * 1.4 + r()
        ctx.beginPath(); ctx.moveTo(128, y)
        ctx.quadraticCurveTo(128 + s * reach * .6, y - 34 - r() * 14, 128 + s * reach * (.86 + r() * .14), y - 62 - r() * 34 + (dry ? r() * 50 : 0))
        ctx.stroke()
      }
    }
    ctx.strokeStyle = dry ? '#8a6c42' : '#8d8a4e'; ctx.lineWidth = 7
    ctx.beginPath(); ctx.moveTo(128, 1024); ctx.lineTo(128, 40); ctx.stroke()
  })
}

export function leafTexture({ hue = 85, spread = 22, saturation = 34, light = 26, seed = 3, count = 210, size = 15, narrow = .42, } = {}) {
  return paint(512, 512, ctx => {
    const r = randomFrom(seed)
    ctx.fillStyle = `hsla(${hue},${saturation}%,${light}%,.01)`; ctx.fillRect(0, 0, 512, 512)
    ctx.strokeStyle = '#4a3b28'
    for (let i = 0; i < 9; i++) { ctx.lineWidth = 2 + r() * 3; ctx.beginPath(); ctx.moveTo(256, 500); ctx.quadraticCurveTo(256 + (r() - .5) * 200, 330, 60 + r() * 392, 50 + r() * 290); ctx.stroke() }
    for (let i = 0; i < count; i++) {
      const a = r() * 6.283, d = Math.sqrt(r()) * 222
      ctx.save(); ctx.translate(256 + Math.cos(a) * d, 240 + Math.sin(a) * d * .95); ctx.rotate(r() * 6.283)
      ctx.fillStyle = `hsl(${hue + (r() - .5) * spread} ${saturation + r() * 16}% ${light * (.6 + i / count * .75) + r() * 6}%)`
      ctx.beginPath(); ctx.ellipse(0, 0, size * (.8 + r() * .7), size * narrow * (.8 + r() * .6), 0, 0, 6.283); ctx.fill(); ctx.restore()
    }
  })
}

export function bladeTexture({ hue = 76, light = 26, saturation = 30, count = 90, tips = false, seed = 5 } = {}) {
  return paint(256, 512, ctx => {
    const r = randomFrom(seed)
    ctx.fillStyle = `hsla(${hue},${saturation}%,${light}%,.01)`; ctx.fillRect(0, 0, 256, 512)
    for (let i = 0; i < count; i++) {
      const x = 128 + (r() - .5) * 120, top = 30 + r() * 260, lean = (x - 128) * .9 + (r() - .5) * 60
      ctx.strokeStyle = `hsl(${hue + (r() - .5) * 26} ${saturation + (r() - .5) * 14}% ${light * (.55 + i / count * .8)}%)`
      ctx.lineWidth = 2.5 + r() * 3.5
      ctx.beginPath(); ctx.moveTo(x, 512); ctx.quadraticCurveTo(x, top + 160, x + lean, top); ctx.stroke()
      if (tips && i % 3 === 0) for (let k = 0; k < 15; k++) { const a = -Math.PI * (.05 + .9 * k / 14); ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x + lean, top); ctx.lineTo(x + lean + Math.cos(a) * 26, top + Math.sin(a) * 24); ctx.stroke() }
    }
  })
}

const wind = { value: 0 }
export const setWind = time => { wind.value = time }

export function foliageMaterial(map, { sway = .16, color = '#ffffff', through = .55, alphaTest = .42, boost = .26 } = {}) {
  const material = new THREE.MeshStandardMaterial({ map, color, alphaTest, side: THREE.DoubleSide, roughness: .78, envMapIntensity: .8, vertexColors: true })
  material.customProgramCacheKey = () => `foliage${sway}${through}${boost}`
  material.onBeforeCompile = shader => {
    shader.uniforms.fClock = wind
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nuniform float fClock;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
          float fPhase = instanceMatrix[3].x * .21 + instanceMatrix[3].z * .17;
        #else
          float fPhase = position.x * .2;
        #endif
        float fBend = (1. - color.a) * ${sway.toFixed(3)};
        transformed += vec3(sin(fClock * 1.3 + fPhase + position.y), sin(fClock * 2.3 + fPhase + position.x * 2.) * .5, cos(fClock * 1.1 + fPhase + position.z)) * fBend;`)
    // Leaf normals already aim outwards, so do not flip them, and let sun leak through from behind.
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;')
      .replace('#include <alphatest_fragment>', `
        // Small mips average leaves with gaps; lift them so distant crowns keep their fullness.
        vec2 fTexel = vMapUv * vec2(textureSize(map, 0));
        float fLod = max(0., .5 * log2(max(dot(dFdx(fTexel), dFdx(fTexel)), dot(dFdy(fTexel), dFdy(fTexel)))));
        diffuseColor.a = texture2D(map, vMapUv).a * (1. + fLod * ${boost.toFixed(2)});
        diffuseColor.a = (diffuseColor.a - alphaTest) / max(fwidth(diffuseColor.a), .0001) + .5;
        if (diffuseColor.a < .5) discard; diffuseColor.a = 1.;`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        #if NUM_DIR_LIGHTS > 0
          float fBack = pow(max(dot(normalize(vViewPosition), -directionalLights[0].direction), 0.), 3.) + .22;
          reflectedLight.directDiffuse += diffuseColor.rgb * vec3(1.2, 1.12, .5) * directionalLights[0].color * fBack * ${through.toFixed(2)} * .32;
        #endif`)
  }
  return material
}

function setColor(geometry, shade, bend) {
  const p = geometry.attributes.position, c = new Float32Array(p.count * 4)
  for (let i = 0; i < p.count; i++) { const s = shade(p, i); c[i * 4] = c[i * 4 + 1] = c[i * 4 + 2] = s; c[i * 4 + 3] = 1 - bend(p, i) }
  geometry.setAttribute('color', new THREE.BufferAttribute(c, 4))
  return geometry
}

/** Date palm: { trunk, crown, skirt }, about 13 m tall, standing on y = 0. */
export function datePalm(seed = 1, fronds = 38, [around, rows] = [12, 46]) {
  const r = randomFrom(seed), height = 9.2 + r() * 2.4, bow = (r() - .5) * 1.6, bow2 = (r() - .5) * 1.2
  const line = t => new THREE.Vector3(bow * t * t, height * t, bow2 * t * t)
  const trunk = new THREE.CylinderGeometry(1, 1, 1, around, rows, true)
  const tp = trunk.attributes.position, uv = trunk.attributes.uv
  for (let i = 0; i < tp.count; i++) {
    const t = tp.getY(i) + .5, a = Math.atan2(tp.getZ(i), tp.getX(i)), c = line(t)
    // old leaf bases spiral up the stem
    const scale = ((t * 23 + a / 6.283) % 1 + 1) % 1
    const k = (.33 - .09 * t + .24 * Math.exp(-t * 14) + .1 * Math.exp(-(((1 - t) * 9) ** 2))) * (1 + .16 * scale + .06 * Math.sin(a * 5 + Math.floor(t * 23) * 2.4))
    tp.setXYZ(i, c.x + Math.cos(a) * k, c.y, c.z + Math.sin(a) * k)
    uv.setXY(i, uv.getX(i) * 2, t * 7)
  }
  trunk.computeVertexNormals()
  const top = line(1)
  const frond = (yaw, lift, length, droop, twist, width) => {
    const g = new THREE.PlaneGeometry(1, 1, 2, 9), p = g.attributes.position, n = g.attributes.normal
    const cy = Math.cos(yaw), sy = Math.sin(yaw)
    for (let i = 0; i < p.count; i++) {
      const across = p.getX(i), t = p.getY(i) + .5
      const out = Math.sin(lift + .0) * 0 + length * (Math.cos(lift) * t * (1 - .18 * t * t * droop))
      const up = length * (Math.sin(lift) * t - droop * .52 * t * t * t)
      const v = -Math.abs(across) * width * .42
      const w = across * width
      const tw = twist * t
      const wx = w * Math.cos(tw) - v * Math.sin(tw), wy = w * Math.sin(tw) + v * Math.cos(tw)
      p.setXYZ(i, top.x + cy * out - sy * wx, top.y + .15 + up + wy, top.z + sy * out + cy * wx)
      const nn = new THREE.Vector3(cy * (.25 + t * .5), 1 - t * .25, sy * (.25 + t * .5)).normalize()
      n.setXYZ(i, nn.x, nn.y, nn.z)
    }
    return g
  }
  const crown = [], skirt = []
  for (let i = 0; i < fronds; i++) {
    const layer = i / fronds, yaw = i * 2.39996 + r() * .3
    crown.push(frond(yaw, 1.32 - layer * 1.5 + (r() - .5) * .16, 3.5 + r() * .9 + Math.sin(layer * 3) * .5, .5 + layer * .85 + r() * .25, (r() - .5) * .9, 1.15))
  }
  for (let i = 0; i < 11; i++) skirt.push(frond(i * 2.4 + r(), -.55 - r() * .55, 2.3 + r() * .7, .7 + r() * .3, (r() - .5) * 1.4, .95))
  const far = (p, i) => Math.min(1, Math.hypot(p.getX(i) - top.x, p.getZ(i) - top.z) / 4)
  const shade = (p, i) => .42 + .58 * Math.min(1, far(p, i) * 1.1 + Math.max(0, p.getY(i) - top.y) * .16)
  return {
    trunk,
    crown: setColor(mergeGeometries(crown), shade, far),
    skirt: setColor(mergeGeometries(skirt), (p, i) => .4 + .5 * far(p, i), (p, i) => far(p, i) * .5),
  }
}

/** Upright tuft of cards: reeds, scrub, grass. */
export function tuft(width, height, cards = 5, seed = 2) {
  const r = randomFrom(seed), parts = []
  for (let i = 0; i < cards; i++) {
    const g = new THREE.PlaneGeometry(width, height, 1, 2)
    g.translate(0, height / 2, 0); g.rotateX((r() - .5) * .6); g.rotateY(i / cards * Math.PI + r() * .4); g.translate((r() - .5) * width * .5, 0, (r() - .5) * width * .5)
    const n = g.attributes.normal, p = g.attributes.position
    for (let k = 0; k < n.count; k++) { const v = new THREE.Vector3(p.getX(k), height * .7, p.getZ(k)).normalize(); n.setXYZ(k, v.x, v.y, v.z) }
    parts.push(g)
  }
  return setColor(mergeGeometries(parts), (p, i) => .45 + .55 * Math.min(1, p.getY(i) / height), (p, i) => Math.min(1, p.getY(i) / height))
}

/** Broken rock: a ball sheared flat by random planes, then roughened. */
export function rock(seed = 1, detail = 4) {
  const r = randomFrom(seed)
  let g = new THREE.IcosahedronGeometry(1, detail)
  const p = g.attributes.position, v = new THREE.Vector3()
  const cuts = Array.from({ length: 13 }, () => [new THREE.Vector3(r() - .5, (r() - .5) * .8, r() - .5).normalize(), .55 + r() * .32])
  const f = Array.from({ length: 5 }, (_, i) => [new THREE.Vector3(r() - .5, r() - .5, r() - .5).multiplyScalar(5 * 1.7 ** i), r() * 6, .07 / 1.6 ** i])
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i)
    for (const [n, d] of cuts) { const over = v.dot(n) - d; if (over > 0) v.addScaledVector(n, -over * .94) }
    const k = f.reduce((s, [w, o, a]) => s + Math.sin(v.dot(w) + o) * a, 1)
    p.setXYZ(i, v.x * k, v.y * k * .78, v.z * k)
  }
  g.computeVertexNormals()
  return g
}

/** rows: [x, y, z, scaleX, scaleY, scaleZ, yaw, pitch, roll] */
export function scatter(geometry, material, rows, { shadow = true, name = '', tints = null } = {}) {
  const mesh = new THREE.InstancedMesh(geometry, material, rows.length), o = new THREE.Object3D(), c = new THREE.Color()
  rows.forEach(([x, y, z, sx, sy, sz, yaw = 0, pitch = 0, roll = 0], i) => {
    o.position.set(x, y, z); o.scale.set(sx, sy, sz); o.rotation.set(pitch, yaw, roll); o.updateMatrix(); mesh.setMatrixAt(i, o.matrix)
    if (tints) mesh.setColorAt(i, c.set(tints[i % tints.length]))
  })
  mesh.name = name; mesh.castShadow = shadow; mesh.receiveShadow = true
  mesh.computeBoundingSphere()
  return mesh
}

/**
 * The same thing in several places, finely made close by and simpler further off. levels: [{ geometry, within, most }]
 * from fine to plain; each place gets the first level it is near enough for. `rows` are as for scatter, or matrices.
 */
export function scatterByDistance(group, levels, material, rows, { shadow = true, name = '' } = {}) {
  const spots = scatter(levels[0].geometry, material, rows.map(p => p.isMatrix4 ? [0, 0, 0, 1, 1, 1] : p)), places = rows.map((p, i) => { const m = new THREE.Matrix4(); if (p.isMatrix4) m.copy(p); else spots.getMatrixAt(i, m); return { m, at: new THREE.Vector3().setFromMatrixPosition(m), d: 0 } })
  spots.dispose()
  const meshes = levels.map(({ geometry, most = rows.length }) => {
    const mesh = new THREE.InstancedMesh(geometry, material, Math.min(most, rows.length)); mesh.name = name; mesh.castShadow = shadow; mesh.receiveShadow = true
    // one sphere around every place, since which of them are drawn changes
    geometry.computeBoundingSphere(); mesh.boundingSphere = new THREE.Sphere().makeEmpty(); const s = new THREE.Sphere(); for (const { m } of places) mesh.boundingSphere.union(s.copy(geometry.boundingSphere).applyMatrix4(m))
    mesh.count = 0; group.add(mesh); return mesh
  })
  const last = new THREE.Vector3(1e6, 0, 0)
  const update = eye => {
    if (last.distanceToSquared(eye) < 9) return
    last.copy(eye); for (const p of places) p.d = p.at.distanceTo(eye); places.sort((a, b) => a.d - b.d)
    for (const mesh of meshes) mesh.count = 0
    for (const { m, d } of places) { const i = levels.findIndex(({ within = Infinity }, k) => d < within && (meshes[k].count < meshes[k].instanceMatrix.count)); if (i >= 0) meshes[i].setMatrixAt(meshes[i].count++, m) }
    for (const mesh of meshes) mesh.instanceMatrix.needsUpdate = true
  }
  update(new THREE.Vector3()); return { meshes, update }
}

/** Plain stand-ins that throw the shadows of finely cut columns and tiles, and are never drawn themselves. */
export function shade(group, geometry, rows = [[0, 0, 0, 1, 1, 1]]) {
  const material = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false })
  const mesh = scatter(geometry, material, rows, { name: 'Shadow shapes' }); mesh.receiveShadow = false; group.add(mesh)
}
/** The stem of datePalm(seed) in a few triangles, to throw its shadow. */
export const palmShade = seed => datePalm(seed, 1, [6, 5]).trunk

/** Leaf-card tree: { wood, leaves }. shape 'broad' (olive, fig), 'pine' (umbrella) or 'cypress' (flame). About 8 m tall. */
export function leafTree(seed = 1, shape = 'broad', cards = 130) {
  const r = randomFrom(seed), wood = [], leaves = [], blobs = []
  const limb = (a, b, r0, r1, sides = 7) => {
    const d = b.clone().sub(a), g = new THREE.CylinderGeometry(r1, r0, d.length(), sides, 1, true)
    g.translate(0, d.length() / 2, 0)
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())); g.translate(a.x, a.y, a.z)
    wood.push(g)
  }
  const V = (x, y, z) => new THREE.Vector3(x, y, z)
  if (shape === 'cypress') {
    limb(V(0, -.4, 0), V(0, 8, 0), .22, .04)
    for (let i = 0; i < 40; i++) { const t = i / 39; blobs.push([V((r() - .5) * .16, .7 + t * 9, (r() - .5) * .16), .1 + .95 * (1 - t) ** .7 * Math.min(1, .45 + t * 3.4), 1.5]) }
  } else {
    const fork = shape === 'pine' ? 5.2 : 1.7 + r() * .6, knee = V((r() - .5) * .8, fork, (r() - .5) * .8)
    limb(V(0, -.5, 0), knee, shape === 'pine' ? .34 : .42, .26, 9)
    const n = shape === 'pine' ? 8 : 7
    for (let i = 0; i < n; i++) {
      const a = i / n * 6.283 + r() * .6, reach = (shape === 'pine' ? 2.6 : 1.7) * (.55 + r() * .6)
      const tip = V(knee.x + Math.cos(a) * reach, knee.y + (shape === 'pine' ? 1.5 + r() * .5 : 1.3 + r() * 2.3), knee.z + Math.sin(a) * reach)
      const bend = knee.clone().lerp(tip, .5).add(V((r() - .5) * .5, .25, (r() - .5) * .5))
      limb(knee, bend, .17, .11, 6); limb(bend, tip, .11, .04, 5)
      blobs.push([tip, shape === 'pine' ? 1.35 : 1.15 + r() * .5, shape === 'pine' ? .48 : .85])
    }
    blobs.push([V(knee.x, knee.y + (shape === 'pine' ? 2 : 3), knee.z), 1.6, shape === 'pine' ? .45 : .8])
  }
  const q = new THREE.Quaternion(), e = new THREE.Euler()
  if (shape === 'cypress') cards = Math.round(cards * 1.8)
  for (let i = 0; i < cards; i++) {
    const [c, size, flat] = blobs[i % blobs.length]
    const a = r() * 6.283, u = r() * 2 - 1, k = Math.sqrt(1 - u * u), out = V(Math.cos(a) * k, u, Math.sin(a) * k)
    const at = out.clone().multiplyScalar(size * (.45 + r() * .5)); at.y *= flat; at.add(c)
    const g = new THREE.PlaneGeometry(1, 1), s = (shape === 'cypress' ? .78 : 1.55) * (.8 + r() * .5)
    g.scale(s, s, s); g.applyQuaternion(q.setFromEuler(e.set(r() * 3, r() * 6.3, r() * 3))); g.translate(at.x, at.y, at.z)
    const n = g.attributes.normal, p = g.attributes.position
    for (let j = 0; j < 4; j++) { const v = V(p.getX(j) - c.x, (p.getY(j) - c.y) / flat + .5, p.getZ(j) - c.z).normalize(); n.setXYZ(j, v.x, v.y, v.z) }
    leaves.push(g)
  }
  const crown = mergeGeometries(leaves); crown.computeBoundingBox()
  const { min, max } = crown.boundingBox
  return { wood: mergeGeometries(wood), leaves: setColor(crown, (p, i) => .34 + .66 * Math.min(1, Math.max(0, (p.getY(i) - min.y) / (max.y - min.y) * .75 + Math.hypot(p.getX(i), p.getZ(i)) / max.x * .35)), () => .5) }
}

/** A curtain of creeper to hang on a wall: flat to local +z, about 3 m wide. */
export function creeper(seed = 1, cards = 34) {
  const r = randomFrom(seed), parts = []
  for (let i = 0; i < cards; i++) {
    const g = new THREE.PlaneGeometry(1.2, 1.2), t = r()
    g.rotateZ(r() * 6.3); g.rotateX((r() - .5) * .9); g.rotateY((r() - .5) * .9)
    g.translate((r() - .5) * 2.6 * (1 - t * .55), -t * 4.4, .12 + r() * .3)
    const n = g.attributes.normal; for (let j = 0; j < 4; j++) n.setXYZ(j, (r() - .5) * .5, .45, .85)
    parts.push(g)
  }
  return setColor(mergeGeometries(parts), () => .6 + r() * .4, () => .15)
}

/** Dense low shrub, about 1.6 m across, sitting on y = 0. */
export function bush(seed = 1, cards = 34) {
  const r = randomFrom(seed), parts = []
  for (let i = 0; i < cards; i++) {
    const a = r() * 6.283, u = r(), k = Math.sqrt(1 - u * u) * .62, g = new THREE.PlaneGeometry(.95, .95)
    g.rotateZ(r() * 6.3); g.rotateX((r() - .5) * 1.6); g.rotateY(a); g.translate(Math.cos(a) * k, .2 + u * .72, Math.sin(a) * k)
    const n = g.attributes.normal, p = g.attributes.position
    for (let j = 0; j < 4; j++) { const v = new THREE.Vector3(p.getX(j), p.getY(j) + .35, p.getZ(j)).normalize(); n.setXYZ(j, v.x, v.y, v.z) }
    parts.push(g)
  }
  return setColor(mergeGeometries(parts), (p, i) => .36 + .64 * Math.min(1, Math.max(0, p.getY(i) / 1.1)), () => .3)
}
