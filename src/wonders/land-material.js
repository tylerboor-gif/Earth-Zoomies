import * as THREE from 'three'

// How a wonder's open country is painted: the photo of a real hillside from tools/wonders/bake_land.py, with
// rock, scanned earth and bushes added where the photo runs out of detail.

/** The two pictures of a baked land. */
export function landPictures(name, anisotropy = 4) {
  const [photo, form] = ['color', 'form'].map(part => { const t = new THREE.TextureLoader().load(`${import.meta.env?.BASE_URL ?? './'}world/wonders/land/${name}_${part}.jpg`); t.flipY = false; t.anisotropy = anisotropy; if (part === 'color') t.colorSpace = THREE.SRGBColorSpace; return t })
  return { photo, form, dispose() { photo.dispose(); form.dispose() } }
}

/**
 * Turns a stone material with two grounds into this one. Every corner of the mesh says what it is with `kind`:
 * x is 0 open ground, 1 paving, 2 masonry, 3 yard; y is how much of the ground there is the real hill.
 * share: where it is not, the stone material's own ground shows; otherwise the photo covers all of it.
 */
export function landMaterial(material, { land, photo, form, rock, masonry = rock, paving = rock, tint = [.27, .235, .165], leaf = [[.016, .024, .010], [.046, .054, .024]], share = false }) {
  const compile = material.onBeforeCompile, key = material.customProgramCacheKey(), { x, z, width, depth } = land, rgb = v => new THREE.Color().setRGB(...v)
  material.customProgramCacheKey = () => `${key}|land`
  material.userData.land = { box: [x, z, width, depth], photo, form, rock, masonry, paving, tint, leaf, share }   // for tools/unreal
  material.onBeforeCompile = (shader, renderer) => {
    compile.call(material, shader, renderer)
    Object.assign(shader.uniforms, { lRock: { value: rock.map }, lPhoto: { value: photo }, lForm: { value: form }, lWall: { value: masonry.map }, lWallN: { value: masonry.normalMap }, lPave: { value: paving.map }, lBox: { value: new THREE.Vector4(x, z, 1 / width, 1 / depth) }, lTint: { value: rgb(tint) }, lDark: { value: rgb(leaf[0]) }, lPale: { value: rgb(leaf[1]) }, lShare: { value: share ? 1 : 0 } })
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 kind; varying vec2 lKind;').replace('#include <begin_vertex>', '#include <begin_vertex>\nlKind = kind;')
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec2 lKind; uniform sampler2D lRock, lPhoto, lForm, lWall, lWallN, lPave; uniform vec4 lBox; uniform vec3 lTint, lDark, lPale; uniform float lShare; vec3 lShape; vec3 lBush = vec3(0.); float bRing = 0.;
        // low round bushes, drawn on the ground: which way the nearest one leans here (xy) and how much of it is seen (z)
        float bHash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
        vec3 bushes(vec2 p, float dense) {
          vec2 q = p - .5, c = floor(q); vec3 best = vec3(0.); float ring = 0.;
          for (int i = 0; i < 4; i++) { vec2 g = c + vec2(float(i & 1), float(i >> 1)); float h = bHash(g); if (h > dense) continue; vec2 o = p - g - .5 + (vec2(bHash(g + 17.3), bHash(g + 41.7)) - .5) * .4; float r = .2 + .26 * bHash(g + 73.1); float d = length(o) / r; d += .16 * sin(atan(o.y, o.x) * 5. + h * 40.); if (d < 1.) best = vec3(o / r, smoothstep(1., .82, d)); else ring = max(ring, smoothstep(1.7, 1., d)); }
          bRing = max(bRing, ring); return best;
        }`)
      .replace('diffuseColor.rgb *= alb;', `
        vec2 lUv = (sPos.xz - lBox.xy) * lBox.zw; lShape = texture2D(lForm, lUv).xyz;
        if (lKind.x < .5) {
          vec3 own = diffuseColor.rgb * alb, seen = texture2D(lPhoto, lUv).rgb, around = textureLod(lPhoto, lUv, 5.).rgb;
          // scrub and rock stand out more from the bare earth than they do from an aircraft
          seen = seen * lTint * clamp(pow(dot(seen, vec3(.33)) / max(dot(around, vec3(.33)), .01), 1.3), .25, 2.2);
          // rock and earth at the size of a house, then bushes, where the photo has dark ground
          float shade_ = dot(texture2D(lPhoto, lUv).rgb, vec3(.33)) / max(dot(around, vec3(.33)), .01), seenFrom = lKind.y * (1. - smoothstep(450., 1000., gFar));
          float broad = dot(sTri(lRock, sPos / 46.).rgb, vec3(.33)); seen *= mix(1., clamp(broad * 6.4, .45, 1.9), .75 * seenFrom);
          float dense = clamp(1.5 - shade_ * .85 + (mid - .5) * 1.1, .16, .9);
          vec3 low = bushes(sPos.xz / 3.4, dense), tall = bushes(sPos.xz / 7.3 + 9.2, dense - .3); lBush = tall.z > .1 ? tall : low; lBush.z *= seenFrom;
          vec3 leaf = mix(lDark, lPale, sHash(floor(sPos.xz / 3.4))) * (.55 + .7 * (1. - dot(lBush.xy, lBush.xy)));
          // close by, the scanned earth gives the photo its grain
          float grain = dot(alb, vec3(.33)) / .16; alb = mix(seen, mix(alb * diffuse, seen, .6) * mix(1., clamp(grain, .5, 1.7), .7), 1. - smoothstep(40., 260., gFar)); diffuseColor.rgb = mix(alb * (1. - .45 * bRing * seenFrom), leaf, lBush.z * .95); diffuseColor.rgb = mix(own, diffuseColor.rgb, max(1. - lShare, lKind.y));
        } else if (lKind.x > 1.5 && lKind.x < 2.5) {
          vec3 w = sTri(lWall, sPos / 5.2).rgb; w = mix(vec3(dot(w, vec3(.33))), w, .55); diffuseColor.rgb = w * (.17 + .27 * big) * vec3(1.02, .94, .80) * mix(vec3(1.), vec3(.55, .6, .45), smoothstep(.45, .8, mid) * .5);
        } else {
          vec3 w = sTri(lPave, sPos / (lKind.x < 1.5 ? 3.6 : 6.)).rgb; vec2 slab = sPos.xz / vec2(1.5, 1.1); slab.x += .5 * floor(mod(slab.y, 2.)); vec2 e = abs(fract(slab) - .5); float gap = smoothstep(.44, .49, max(e.x, e.y)) * (1. - smoothstep(20., 70., gFar)), own = sHash(floor(slab));
          diffuseColor.rgb = lKind.x < 1.5 ? mix(vec3(dot(w, vec3(.33))), w, .5) * (.62 + .3 * own * (1. - smoothstep(40., 120., gFar)) + .3 * mid) * (1. - .55 * gap) * vec3(.62, .58, .51) : mix(w * vec3(.46, .39, .30), alb * diffuse, .35 + .4 * smoothstep(.4, .7, mid));
        }`)
      .replace('normal = normalize((viewMatrix * vec4(gNormal, 0.)).xyz);', `
        if (lKind.x < .5) { vec2 lean = (lShape.xy * 2. - 1.) * lKind.y; vec3 real = vec3(lean.x, sqrt(max(.02, 1. - dot(lean, lean))), lean.y); gNormal = normalize(mix(gN, real, lKind.y) + (gNormal - gN) * (1. - .6 * lKind.y) + vec3(lBush.x, 0., lBush.y) * lBush.z * 1.1); }
        else if (lKind.x > 1.5 && lKind.x < 2.5) gNormal = sTriN(lWallN, sPos / 5.2, gN, 1.);
        normal = normalize((viewMatrix * vec4(gNormal, 0.)).xyz);`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        if (lKind.x < .5) reflectedLight.directDiffuse *= mix(1., smoothstep(.1, .8, lShape.z), lKind.y);`)
  }
  return material
}
