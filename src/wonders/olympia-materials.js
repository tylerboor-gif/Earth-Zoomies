import LAND from './land/olympia.js'
import { landMaterial, landPictures } from './land-material.js'
import * as THREE from 'three'
import { createRhodesMaterials } from './rhodes-materials.js'
import { STONE_NOISE, stoneMaterial, stoneSet } from './stone.js'
import { ZEUS } from './olympia-layout.js'

// Marble, paint, gold and ivory for the temple of Zeus. Everything inside the hall is lit by what a
// closed room would get: the doorway, the opening in the roof, the sunlit floor and the fire bowls.

/** Fire bowls in the hall: x, y, z of the flame's foot. The shader below lights the room with the first four. */
export const BOWLS = Object.freeze([[-10.6, 10.6, -9.7], [-10.6, 10.6, 9.7], [31, 10.6, -9.7], [31, 10.6, 9.7]])

const chain = (material, key, edit) => {
  const compile = material.onBeforeCompile, old = material.customProgramCacheKey()
  material.customProgramCacheKey = () => `${old}|${key}`
  material.onBeforeCompile = (shader, renderer) => { compile.call(material, shader, renderer); edit(shader) }
  return material
}
const v3 = (x, y, z) => `vec3(${x.toFixed(2)}, ${y.toFixed(2)}, ${z.toFixed(2)})`

/** What polished gold and marble see around them in the hall. */
export function hallEnvironment(renderer) {
  const room = new THREE.Scene(), made = []
  const put = (geometry, r, g, b, x, y, z) => { const m = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }); m.color.setRGB(r, g, b); const o = new THREE.Mesh(geometry, m); o.position.set(x, y, z); room.add(o); made.push(geometry, m) }
  put(new THREE.BoxGeometry(76, 40, 35), .085, .058, .038, 0, 20, 0)
  put(new THREE.BoxGeometry(75.8, .1, 34.8), .13, .088, .055, 0, .1, 0)
  put(new THREE.BoxGeometry(75.8, .1, 34.8), .020, .015, .012, 0, 39.8, 0)
  for (let i = -4; i < 5; i++) for (const s of [-1, 1]) put(new THREE.BoxGeometry(2.4, 34, 2.4), .15, .10, .066, i * 9, 17, s * 12)
  put(new THREE.PlaneGeometry(12, 24).rotateY(Math.PI / 2), 3.4, 2.15, 1.15, 37.4, 12, 0)          // the doorway at sunrise
  put(new THREE.PlaneGeometry(44, 6.6).rotateX(Math.PI / 2), 2.5, 1.5, .72, 16, .3, 0)              // sun along the floor
  put(new THREE.PlaneGeometry(28, 12).rotateX(Math.PI / 2), 2.3, 2.9, 3.9, 2, 39.5, 0)              // open sky
  for (const [x, y, z] of BOWLS) put(new THREE.SphereGeometry(1.3, 10, 8), 26, 10.5, 2.6, x, y - 3, z)
  const pmrem = new THREE.PMREMGenerator(renderer), target = pmrem.fromScene(room, .015, .1, 200, { position: new THREE.Vector3(-4, 13, 0) })
  pmrem.dispose(); for (const m of made) m.dispose()
  return target
}

export function createOlympiaMaterials({ quality = 'balanced', maxAnisotropy = 8 } = {}) {
  const base = createRhodesMaterials({ quality, maxAnisotropy })
  const lime = stoneSet('limestone', maxAnisotropy), crag = stoneSet('crag', maxAnisotropy), earth = stoneSet('earth', maxAnisotropy), stucco = stoneSet('plaster', maxAnisotropy)
  const flicker = { value: new THREE.Vector4(1, 1, 1, 1) }, clock = { value: 0 }

  const inHall = (material, { fill = 1 } = {}) => chain(material, `hall${fill}`, shader => {
    shader.uniforms.hFlicker = flicker
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 hPos;').replace('#include <fog_vertex>', `#include <fog_vertex>
      vec4 hP = vec4(transformed, 1.);
      #ifdef USE_INSTANCING
        hP = instanceMatrix * hP;
      #endif
      hPos = (modelMatrix * hP).xyz;`)
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 hPos; uniform vec4 hFlicker;`)
      .replace('#include <lights_fragment_end>', `
        #if NUM_DIR_LIGHT_SHADOWS == 0
          reflectedLight.directDiffuse *= .16; reflectedLight.directSpecular *= .16; // no shadows on this setting, so the walls must hold the sun back here
        #endif
        // position, reach, colour and the way each light looks (zero for all around)
        vec3 hAt[7]; vec3 hTint[7]; vec4 hWay[7];
        hAt[0] = vec3(2., 47., 0.); hTint[0] = vec3(.95, 1.32, 1.95) * 1.15; hWay[0] = vec4(0., -1., 0., 24.);
        hAt[1] = vec3(39., 15., 0.); hTint[1] = vec3(1.7, 1.12, .62) * .3; hWay[1] = vec4(-1., 0., 0., 22.);
        hAt[2] = vec3(-3., 4.4, 0.); hTint[2] = vec3(1.6, .98, .46) * .24; hWay[2] = vec4(0., 1., 0., 14.);
        ${BOWLS.map(([x, y, z], i) => `hAt[${i + 3}] = ${v3(x, y + 1.6, z)}; hTint[${i + 3}] = vec3(2.1, .98, .34) * .42 * hFlicker[${i}]; hWay[${i + 3}] = vec4(0., 0., 0., 7.);`).join('\n')}
        for (int i = 0; i < 7; i++) {
          vec3 to = hAt[i] - hPos; float d = length(to); to /= d;
          float reach = d / hWay[i].w, aim = dot(hWay[i].xyz, hWay[i].xyz) > 0. ? smoothstep(-.1, .8, dot(-to, hWay[i].xyz)) : 1.;
          IncidentLight hLight; hLight.visible = true; hLight.direction = normalize((viewMatrix * vec4(to, 0.)).xyz); hLight.color = hTint[i] * aim * ${fill.toFixed(2)} / (.25 + reach * reach);
          RE_Direct(hLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
        }
        #include <lights_fragment_end>`)
  })

  const wrought = (material, { hammer = .10, tarnish = .3, key = '', pattern = '', whole = false } = {}) => chain(material, `wrought${hammer}${key}`, shader => {
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 wPos, wNor;').replace('#include <fog_vertex>', `#include <fog_vertex>
      vec4 wP = vec4(transformed, 1.); vec3 wN = objectNormal;
      #ifdef USE_INSTANCING
        wP = instanceMatrix * wP; wN = mat3(instanceMatrix) * wN;
      #endif
      wPos = (modelMatrix * wP).xyz; wNor = normalize(mat3(modelMatrix) * wN);`)
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 wPos, wNor; ${STONE_NOISE} float wRough; vec3 wBump;`)
      .replace('#include <map_fragment>', `
        vec3 wa = abs(normalize(wNor)); vec2 wp = wa.x > max(wa.y, wa.z) ? wPos.zy : wa.y > wa.z ? wPos.xz : wPos.xy;
        ${whole ? 'wp = vec2(wPos.x + .83 * wPos.z, wPos.y - .37 * wPos.z + .29 * wPos.x);   // one slanting view of it all, so that no line shows where two would meet' : ''}
        float wpx = max(length(dFdx(wPos)), length(dFdy(wPos))), wNear = 1. - smoothstep(.02, .11, wpx);
        float wa1 = sNoise(wp * 5.), beat = wNear * ${hammer.toFixed(3)};
        wBump = vec3(sNoise(wp * 5. + 3.) - .5, wa1 - .5, sNoise(wp * 5. + 11.) - .5) * beat + vec3(sNoise(wp * 21.) - .5, sNoise(wp * 21. + 7.) - .5, sNoise(wp * 21. + 13.) - .5) * beat * .6;
        float worn = sFbm(wp * .55 + 2.); wRough = mix(-.06, .16, worn);
        diffuseColor.rgb *= mix(1., .55 + .8 * worn, ${tarnish.toFixed(2)});
        ${pattern}`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(roughness + wRough, .08, 1.);')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize(normal + (viewMatrix * vec4(wBump, 0.)).xyz);')
  })
  // Pausanias: the god's robe is worked with figures of animals and with lilies.
  const lilies = `
    vec2 cell = wp / 1.18; cell.x += .5 * mod(floor(cell.y), 2.); vec2 id = floor(cell), c = fract(cell) - .5; c.x *= mod(id.x + id.y, 2.) < .5 ? 1. : -1.;
    float bloom_ = 0.;
    for (int i = -1; i <= 1; i++) { float a = float(i) * .62; vec2 q = mat2(cos(a), -sin(a), sin(a), cos(a)) * (c + vec2(0., .12)); q.x += .25 * q.y * q.y * float(i); bloom_ = max(bloom_, 1. - smoothstep(.75, 1., length((q - vec2(0., .22)) / vec2(.065, .20)))); }
    bloom_ = max(bloom_, (1. - smoothstep(.012, .022, abs(c.x + .05 * sin(c.y * 9.)))) * step(-.42, c.y) * step(c.y, -.05));
    bloom_ = max(bloom_, 1. - smoothstep(.8, 1., length((abs(c) - vec2(.095, .30)) * mat2(.8, .6, -.6, .8) / vec2(.11, .035))) * 1.); 
    vec2 dotted = fract(cell * vec2(1., 1.) + .5) - .5; float stud = 1. - smoothstep(.030, .040, length(dotted));
    float inlay = max(bloom_, stud) * (1. - smoothstep(.02, .16, wpx)) ;
    float rim = clamp(fwidth(inlay) * 2., 0., 1.) * inlay;
    diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(.95, .80, .55), vec3(.75, .20, .07), step(.5, sHash(id + 3.))), inlay * .55);
    wRough += inlay * .10 - .05; wBump += (sNoise(wp * 3.) - .5) * .04;`
  const eye = (x, y, z) => v3(ZEUS.x + z * ZEUS.scale, ZEUS.y + y * ZEUS.scale, -x * ZEUS.scale)
  const face = `
    for (int i = 0; i < 2; i++) { // plain carved eyes: the bare ivory of the ball, a little smoother than the skin around it
      vec3 e = wPos - (i == 0 ? ${eye(.73, 25.01, -4.82)} : ${eye(-.47, 25.01, -4.82)}); float far = length(e.zy);
      float ball = (1. - smoothstep(.12, .20, far)) * smoothstep(.08, .14, e.x) * step(length(e), .34); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.93, .88, .79), ball * .5); wRough -= .12 * ball;
      diffuseColor.rgb *= 1. - .38 * ball * smoothstep(-.02, .10, e.y);              // shaded by the lid, which gives him his gaze
    }
    { // lips and cheeks were tinted
      vec3 lip = wPos - ${eye(.13, 23.72, -4.2)}; float on = 1. - smoothstep(.62, 1.05, length(lip.zy / vec2(.34, .115))); diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(.86, .50, .42), on * step(-1.2, lip.x) * step(length(lip), 1.3) * .8);
      for (int i = 0; i < 2; i++) { vec3 c = wPos - (i == 0 ? ${eye(.95, 24.2, -4.8)} : ${eye(-.69, 24.2, -4.8)}); diffuseColor.rgb *= mix(vec3(1.), vec3(1.03, .84, .76), exp(-dot(c, c) * 7.)); }
    }
    // the ivory was laid in plates over a wooden core
    float seam = 1. - smoothstep(.004, .012 + wpx, abs(fract(wPos.y * .52 + .015 * sin(wPos.x * 2.3 + wPos.z * 1.7)) - .5) / .52); diffuseColor.rgb *= 1. - .12 * seam * wNear;
    float grain = sNoise(vec2(wPos.x * 4.6 + wPos.z * 5.3, wPos.y * .8)); diffuseColor.rgb *= mix(vec3(.97, .92, .83), vec3(1.02), grain);
    diffuseColor.rgb *= mix(vec3(1.05, .72, .50), vec3(1.), smoothstep(.12, .75, vColor.r));`

  const metal = (color, roughness, more = {}) => new THREE.MeshStandardMaterial({ metalness: 1, roughness, ...more, color })
  const goldTone = new THREE.Color().setRGB(1.0, .66, .235)
  const paint = tint => stoneMaterial(lime, { tile: 3, tint, saturation: .15, normal: .35, dust: .06, dustColor: '#b8a88c', macro: .3 })
  const enamel = createPanels(maxAnisotropy)
  const mats = {
    temple: stoneMaterial(lime, { blocks: true, marble: .6, tile: 4.6, tint: '#f6ecda', saturation: .34, normal: .55, chip: .05, dust: .1, dustColor: '#b9ab90', macro: .26 }),
    column: stoneMaterial(lime, { marble: .6, tile: 4.2, tint: '#f6ecda', saturation: .32, normal: .5, dust: .08, macro: .26 }),
    tiles: stoneMaterial(lime, { tile: 3.2, tint: '#d9cdb8', saturation: .4, normal: .7, dust: .1, dustColor: '#8d8468', macro: .5, moss: .35 }),
    blue: paint('#22447c'), red: paint('#8c2a1c'),
    paving: stoneMaterial(lime, { blocks: true, tile: 3.8, tint: '#c2b69f', saturation: .5, normal: .8, chip: .06, dust: .22, dustColor: '#8f8468', macro: .4, wet: .5 }),
    crag: stoneMaterial(crag, { tile: 7, tint: '#8f8776', saturation: .5, normal: 1.5, dust: .2, dustColor: '#6d6a4a', macro: .4, moss: .45 }),
    ground: stoneMaterial(earth, { tile: 11, tint: '#c4ae7c', saturation: .8, normal: .9, dust: 0, macro: .3, greenColor: '#6f8a34', wet: .3, blend: { set: crag, tile: 15, tint: '#938c7c' } }),
    ash: stoneMaterial(earth, { tile: 6, tint: '#a49c92', saturation: .12, normal: 1.1, dust: .3, dustColor: '#b9b2a8', macro: .5 }),
    bronzeFigure: stoneMaterial(lime, { vertexAo: true, patina: true, tile: 3, tint: '#8a6236', saturation: .5, normal: .5, roughness: .5, dust: 0, macro: .3, metalness: .8 }),
    marbleFigure: stoneMaterial(lime, { vertexAo: true, plain: true, tile: 3, tint: '#fbf1e0', saturation: .2, normal: .35, dust: .05, macro: .2 }),
    gilt: wrought(metal(goldTone, .30)), giltFigure: wrought(metal(goldTone, .30, { vertexColors: true })),
    core: new THREE.MeshStandardMaterial({ color: '#4a4034', roughness: 1, side: THREE.DoubleSide }),
    // ---- the hall
    hallBlocks: stoneMaterial(stucco, { blocks: true, marble: 1, tile: 5, tint: '#fff4e2', saturation: 1, normal: .10, roughness: .9, chip: .03, dust: 0, macro: .08 }),
    hallColumn: stoneMaterial(stucco, { marble: 1, plain: true, tile: 5, tint: '#fffaf0', saturation: 1, normal: .07, roughness: .7, dust: 0, macro: .06 }),
    hallBlue: stoneMaterial(stucco, { tile: 4, tint: '#274f8a', saturation: .1, normal: .2, roughness: .7, dust: 0, macro: .25 }),
    hallRed: stoneMaterial(stucco, { tile: 4, tint: '#7c2418', saturation: .1, normal: .2, roughness: .6, dust: 0, macro: .25 }),
    hallFloor: stoneMaterial(stucco, { blocks: true, marble: 1, tile: 4, tint: '#cdbfa8', saturation: 1, normal: .05, roughness: .42, chip: .02, dust: 0, macro: .12 }),
    slate: stoneMaterial(crag, { tile: 2.4, tint: '#26303c', saturation: .35, normal: .25, roughness: .34, dust: 0, macro: .35, plain: true }),
    timber: chain(new THREE.MeshStandardMaterial({ color: '#7b5230', roughness: .72 }), 'plank', shader => {
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 tPos, tNor;').replace('#include <fog_vertex>', '#include <fog_vertex>\ntPos = (modelMatrix * vec4(transformed, 1.)).xyz; tNor = normalize(mat3(modelMatrix) * objectNormal);')
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 tPos, tNor; ${STONE_NOISE}`).replace('#include <map_fragment>', `
        vec2 q = abs(tNor.x) > .7 ? tPos.zy : vec2(tPos.x, tPos.z * 1.03); q = abs(tNor.z) > .7 ? tPos.xy : q;
        float ring = sFbm(vec2(q.x * .35, q.y * 6.)), board = fract(q.y / .9), nearT = 1. - smoothstep(.03, .2, length(fwidth(q)));
        diffuseColor.rgb *= (.55 + .9 * ring) * mix(1., smoothstep(0., .05, board) * smoothstep(1., .95, board), nearT) * (.75 + .5 * sHash(vec2(floor(q.y / .9), 2.)));`)
    }),
    curtain: chain(new THREE.MeshStandardMaterial({ color: '#5b0f24', roughness: .82, side: THREE.DoubleSide }), 'woven', shader => {
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 cPos;').replace('#include <fog_vertex>', '#include <fog_vertex>\ncPos = position;')
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 cPos; ${STONE_NOISE}`).replace('#include <map_fragment>', `
        float cpx = length(fwidth(cPos)), hem = max(smoothstep(.02, .03, abs(cPos.y - 6.) - .9) < .5 ? 1. : 0., smoothstep(.02, .03, abs(cPos.y - 34.4) - .9) < .5 ? 1. : 0.);
        vec2 k = vec2(cPos.z, cPos.y) / 2.6; k.x += .5 * mod(floor(k.y), 2.); vec2 f = fract(k) - .5; float a = atan(f.y, f.x), star = 1. - smoothstep(.0, .02 + cpx * .3, length(f) - .17 * (.62 + .38 * cos(a * 8.)));
        star = max(star, (1. - smoothstep(0., .02 + cpx * .3, abs(length(f) - .27) - .012)));
        float wave = 1. - smoothstep(.0, .06, abs(abs(fract(cPos.z * .8) - .5) * 1.6 - .4 - (fract(cPos.y / 1.8) - .5)) - .07);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.62, .33, .07), max(star * (1. - hem) * .8, hem * wave * .9));
        diffuseColor.rgb *= .82 + .36 * sNoise(cPos.zy * vec2(26., 40.)) * (1. - smoothstep(.01, .05, cpx));`)
    }),
    panel: new THREE.MeshStandardMaterial({ map: enamel.colour, roughnessMap: enamel.rough, metalnessMap: enamel.rough, metalness: 1, roughness: 1 }),
    ebony: wrought(new THREE.MeshStandardMaterial({ color: '#1c120c', roughness: .34 }), { hammer: .02, key: 'ebony' }),
    hallGold: wrought(metal(goldTone, .27)),
    statueGold: wrought(metal(goldTone, .27, { vertexColors: true })),
    robe: wrought(metal(goldTone, .30, { vertexColors: true }), { hammer: .05, tarnish: .22, key: 'lilies', pattern: lilies }),
    hair: wrought(metal(new THREE.Color().setRGB(.86, .47, .13), .33, { vertexColors: true }), { hammer: .05 }),
    wreath: wrought(metal(new THREE.Color().setRGB(.42, .50, .15), .34, { vertexColors: true }), { hammer: .03, key: 'wreath' }),
    ivory: wrought(new THREE.MeshStandardMaterial({ color: '#f0d9b8', roughness: .36, vertexColors: false }), { hammer: .012, tarnish: .10, key: 'ivory', pattern: face, whole: true }),
    oil: wrought(new THREE.MeshStandardMaterial({ color: '#0d0905', roughness: .10, metalness: .2 }), { hammer: .03, key: 'oil' }),
    bowl: wrought(metal('#7a4d26', .38), { key: 'bowl' }),
  }
  const pictures = landPictures('olympia', maxAnisotropy); landMaterial(mats.ground, { land: LAND, ...pictures, rock: crag, share: true, tint: [.24, .25, .125], leaf: [[.020, .030, .010], [.055, .072, .024]] })
  // the ivory reads the baked shade itself, tinted warm like skin
  mats.ivory.vertexColors = true
  chain(mats.ivory, 'shade', shader => { shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', 'diffuseColor.rgb *= mix(.45, 1., smoothstep(0., .8, vColor.r));') })
  mats.column.color.multiplyScalar(1.02); mats.temple.color.multiplyScalar(1.02)
  base.bark.color.set('#6d6256'); base.roof.color.multiplyScalar(.72)
  const hall = [mats.hallBlue, mats.hallRed, mats.hallBlocks, mats.hallColumn, mats.hallFloor, mats.slate, mats.timber, mats.curtain, mats.panel, mats.ebony, mats.hallGold, mats.statueGold, mats.robe, mats.hair, mats.wreath, mats.ivory, mats.bowl, mats.oil]
  for (const m of hall) inHall(m, { fill: m === mats.timber ? .8 : 1 })
  return {
    ...base, ...mats, hall,
    setHall(texture) { for (const m of hall) { m.envMap = texture; m.envMapIntensity = m.metalness > .5 ? .62 : .27; m.needsUpdate = true } },
    update(time) {
      clock.value = time
      flicker.value.set(...[0, 1.7, 3.1, 4.6].map(p => 1 + .10 * Math.sin(time * 8.3 + p * 3) + .08 * Math.sin(time * 14.9 + p * 7) + .05 * Math.sin(time * 23.7 + p)))
    },
    dispose() { base.dispose(); for (const s of [pictures, lime, crag, earth, stucco, enamel.colour, enamel.rough, ...Object.values(mats)]) s.dispose() },
  }
}

/** Blue enamel panels with gold palmettes, a wave border and meanders, for the throne and its screens. */
function createPanels(anisotropy) {
  const size = 1024, make = () => { const c = document.createElement('canvas'); c.width = c.height = size; return c }
  const colour = make(), rough = make(), a = colour.getContext('2d'), b = rough.getContext('2d')
  // green is roughness, blue is metal
  const ENAMEL = 'rgb(0,62,0)', GOLD = 'rgb(0,72,255)'
  const both = (draw, tone, surface = GOLD) => { for (const [c, t] of [[a, tone], [b, surface]]) { c.fillStyle = c.strokeStyle = t; draw(c) } }
  both(c => c.fillRect(0, 0, size, size), '#0c2350', ENAMEL)
  both(c => c.fillRect(120, 120, 784, 784), '#0a1a3e', ENAMEL)
  const gold = '#e9ae4a'
  both(c => { for (const [i, w] of [[12, 14], [108, 8], [128, 4]]) { c.lineWidth = w; c.strokeRect(i, i, size - 2 * i, size - 2 * i) } }, gold)
  // running meander
  both(c => {
    c.lineWidth = 9; c.lineJoin = 'miter'
    for (let side = 0; side < 4; side++) {
      c.save(); c.translate(512, 512); c.rotate(side * Math.PI / 2); c.translate(-512, -512)
      for (let i = 0; i < 12; i++) { const x = 104 + i * 68; c.beginPath(); c.moveTo(x, 92); c.lineTo(x, 34); c.lineTo(x + 50, 34); c.lineTo(x + 50, 74); c.lineTo(x + 22, 74); c.lineTo(x + 22, 54); c.moveTo(x, 92); c.lineTo(x + 68, 92); c.stroke() }
      c.restore()
    }
  }, gold)
  // a great palmette over spirals
  const petal = (c, angle, length, width) => { c.save(); c.rotate(angle); c.beginPath(); c.moveTo(0, 0); c.bezierCurveTo(-width, -length * .45, -width * .9, -length * .95, 0, -length); c.bezierCurveTo(width * .9, -length * .95, width, -length * .45, 0, 0); c.fill(); c.restore() }
  const palmette = (c, x, y, s, flip = 1) => { c.save(); c.translate(x, y); c.scale(s, s * flip); for (let i = -5; i <= 5; i++) petal(c, i * .27, 210 - Math.abs(i) * 14, 20); c.beginPath(); c.arc(0, 0, 26, 0, 7); c.fill(); c.lineWidth = 13; for (const k of [-1, 1]) { c.beginPath(); for (let t = 0; t < 40; t++) { const q = t * .24, r = 78 * (1 - t / 46); c.lineTo(k * (92 + Math.cos(q) * r), 62 - Math.sin(q) * r) } c.stroke() } c.restore() }
  both(c => { palmette(c, 512, 470, 1.45); palmette(c, 512, 640, 1, -1) }, gold)
  both(c => { for (const [x, y] of [[210, 210], [814, 210], [210, 814], [814, 814]]) for (let i = 0; i < 8; i++) { c.save(); c.translate(x, y); petal(c, i * Math.PI / 4, 58, 17); c.restore() } }, '#f2dcb4', 'rgb(0,90,0)')
  both(c => { for (const [x, y] of [[210, 210], [814, 210], [210, 814], [814, 814]]) { c.beginPath(); c.arc(x, y, 14, 0, 7); c.fill() } }, '#a3271b', ENAMEL)
  const texture = (canvas, srgb) => { const t = new THREE.CanvasTexture(canvas); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = anisotropy; return t }
  return { colour: texture(colour, true), rough: texture(rough, false) }
}

