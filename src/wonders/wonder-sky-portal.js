import * as THREE from 'three'
import { BABYLON } from './babylon-layout.js'
import { RHODES } from './rhodes-layout.js'
import { GIZA } from './giza-layout.js'
import { PHAROS } from './pharos-layout.js'
import { OLYMPIA } from './olympia-layout.js'
import { MAUSOLEUM } from './mausoleum-layout.js'
import { ARTEMIS } from './artemis-layout.js'

const METERS_PER_DEG_LAT = 111_195
const EARTH_DIAMETER = 12_742_000
const VISIBLE_RANGE = 3600

function wrappedLonDelta(lonA, lonB) {
  let diff = lonA - lonB
  if (diff > 180) diff -= 360
  if (diff < -180) diff += 360
  return diff
}

function createPortalDiscMaterial(style, sharedTime) {
  const isRhodes = style === 'rhodes'
  const isGiza = style === 'giza'
  const isPharos = style === 'pharos'
  const isOlympia = style === 'olympia'
  const isMausoleum = style === 'mausoleum'
  const isArtemis = style === 'artemis'
  const uniforms = {
    uTime: sharedTime,
    uOpacity: { value: 1 },
  }
  const silhouetteGLSL = isRhodes
    ? `
      // Sunlit Aegean Sea & sculpted bronze Colossus silhouette straddling the harbor mouth
      vec3 zenith = vec3(0.06, 0.30, 0.62);
      vec3 sunset = vec3(1.0, 0.72, 0.36);
      vec3 seaCol = vec3(0.04, 0.36, 0.56);
      float grad = clamp(p.y * 0.5 + 0.5, 0.0, 1.0);
      vec3 mirage = mix(sunset, zenith, smoothstep(0.36, 0.96, grad));
      float wave = 0.015 * sin(p.x * 16.0 + uTime * 2.1);
      float sea = step(p.y + wave, -0.32);
      mirage = mix(mirage, seaCol + vec3(0.18, 0.35, 0.32) * (0.5 + 0.5 * sin(p.x * 26.0 + uTime * 3.0)), sea);
      // Blazing Aegean sun right behind Helios's crown
      float sunD = length(p - vec2(0.0, 0.16));
      mirage += vec3(1.0, 0.88, 0.50) * exp(-sunD * sunD * 8.5) * 0.95;
      // Twin marble harbor piers + bronze legs straddling the bay + torso & raised torch
      float piers = step(p.y, -0.22) * step(0.24, abs(p.x)) * step(abs(p.x), 0.78);
      float legs = step(-0.26, p.y) * step(p.y, 0.04) * step(abs(abs(p.x) - mix(0.28, 0.10, (p.y + 0.26) / 0.30)), 0.075);
      float torso = step(0.02, p.y) * step(p.y, 0.30) * step(abs(p.x), 0.14);
      float head = step(length(p - vec2(0.0, 0.38)), 0.085);
      float torchArm = step(0.24, p.y) * step(p.y, 0.58) * step(abs(p.x - 0.18), 0.048);
      float flame = exp(-pow(length((p - vec2(0.18, 0.64)) * vec2(1.4, 1.0)) * 7.5, 2.0));
      float statue = max(max(legs, torso), max(head, torchArm));
      mirage = mix(mirage, vec3(0.92, 0.88, 0.80), piers * 0.90);
      mirage = mix(mirage, vec3(0.68, 0.44, 0.18), statue * 0.92);
      mirage += vec3(1.0, 0.76, 0.22) * flame * 1.4;
      vec3 energy = mix(vec3(0.22, 0.78, 1.0), vec3(1.0, 0.82, 0.34), irid);
    `
    : isArtemis
      ? `
      // A pale spring sky, green hills, and the white temple with its double in still water, framed in blossom
      float line = -0.20, down = step(p.y, line), h = abs(p.y - line);
      vec2 at2 = vec2(p.x + down * (0.012 * sin(p.y * 70.0 + uTime * 2.2) + 0.006 * sin(p.y * 151.0 - uTime * 3.0)), h);
      float q = abs(at2.x);
      vec3 mirage = mix(vec3(1.02, 0.90, 0.82), vec3(0.36, 0.58, 0.86), smoothstep(0.0, 0.85, h));
      mirage += vec3(0.24, 0.20, 0.15) * smoothstep(0.45, 0.9, sin(at2.x * 3.1 + h * 9.0 + 0.6) * 0.5 + 0.5) * smoothstep(0.2, 0.6, h);
      float hill = step(h, 0.13 + 0.05 * sin(at2.x * 3.4 + 0.8) + 0.02 * sin(at2.x * 9.0));
      mirage = mix(mirage, mix(vec3(0.46, 0.60, 0.40), vec3(0.62, 0.70, 0.62), h * 5.0), hill);
      float stair = step(h, 0.075) * step(q, 0.66 - floor(h / 0.0125) * 0.013);
      float hall = step(0.075, h) * step(h, 0.41) * step(q, 0.565);
      float shaft = abs(fract(at2.x / 0.142 + 0.5) - 0.5), swell_ = 0.20 + 0.06 * (step(h, 0.10) + step(0.385, h));
      float column = hall * step(shaft, swell_);
      float beam = step(0.41, h) * step(h, 0.475) * step(q, 0.60);
      float gable = step(0.475, h) * step(h, 0.475 + 0.215 * (1.0 - q / 0.62)), field = step(0.49, h) * step(h, 0.475 + 0.215 * (1.0 - q / 0.55));
      float window = step(0.505, h) * step(h, 0.585) * step(q, 0.05) + step(0.505, h) * step(h, 0.545) * step(abs(q - 0.19), 0.02);
      vec3 marble = mix(vec3(0.80, 0.74, 0.70), vec3(1.10, 1.02, 0.90), smoothstep(-0.5, 0.5, at2.x)) * (1.0 - 0.28 * smoothstep(0.05, 0.24, shaft) * hall);
      mirage = mix(mirage, vec3(0.42, 0.36, 0.34), hall);
      mirage = mix(mirage, marble, max(max(stair, column), max(beam, gable)));
      mirage = mix(mirage, vec3(0.16, 0.32, 0.62), field); mirage = mix(mirage, vec3(1.15, 0.92, 0.62), min(window, 1.0));
      mirage = mix(mirage, vec3(1.0, 0.76, 0.30), step(length(vec2(at2.x, (h - 0.71) * 0.9)), 0.034));
      mirage = mix(mirage, mirage * vec3(0.52, 0.62, 0.66) + vec3(0.02, 0.05, 0.07), down);
      // blossom hangs in from above
      vec2 bloom = p * 13.0; float cell = fract(sin(dot(floor(bloom), vec2(12.9, 78.2))) * 43758.5);
      float bough = smoothstep(0.62, 0.86, length(p * vec2(0.95, 1.0)) + 0.10 * sin(p.x * 9.0) - 0.25 * step(p.y, 0.1)) * step(0.0, p.y);
      mirage = mix(mirage, mix(vec3(1.05, 0.74, 0.80), vec3(1.10, 0.96, 0.96), cell), bough * smoothstep(0.52, 0.30, length(fract(bloom) - 0.5 + 0.2 * (cell - 0.5))));
      vec3 energy = mix(vec3(1.0, 0.72, 0.82), vec3(0.68, 0.90, 0.60), irid);
    `
    : isMausoleum
      ? `
      // Midnight blue, a full moon, and the white tomb above a dark harbor, with lamps behind its columns
      float grad = clamp(p.y * 0.5 + 0.5, 0.0, 1.0);
      vec3 mirage = mix(vec3(0.16, 0.22, 0.40), vec3(0.02, 0.04, 0.13), smoothstep(0.30, 0.90, grad));
      vec2 grid = p * 17.0, cell = floor(grid); float seed = fract(sin(dot(cell, vec2(12.99, 78.23))) * 43758.5);
      mirage += vec3(0.85, 0.92, 1.0) * step(0.72, seed) * exp(-dot(fract(grid) - 0.5, fract(grid) - 0.5) * 60.0) * (0.6 + 0.4 * sin(uTime * 2.0 + seed * 60.0));
      vec2 m = p - vec2(0.50, 0.46); float moonD = length(m);
      mirage += vec3(0.42, 0.52, 0.74) * exp(-moonD * 5.0) * 0.7;
      mirage = mix(mirage, vec3(1.25, 1.22, 1.10) - 0.22 * step(0.2, sin(m.x * 60.0) * sin(m.y * 52.0 + 1.0)), 1.0 - smoothstep(0.105, 0.118, moonD));
      float hill = step(p.y, -0.24 + 0.05 * sin(p.x * 4.0 + 1.0) + 0.02 * sin(p.x * 11.0));
      mirage = mix(mirage, vec3(0.055, 0.075, 0.12), hill);
      mirage += vec3(1.0, 0.58, 0.22) * hill * step(0.80, fract(sin(dot(floor(p * vec2(24.0, 34.0)), vec2(41.3, 17.7))) * 9731.7)) * exp(-dot(fract(p * vec2(24.0, 34.0)) - 0.5, fract(p * vec2(24.0, 34.0)) - 0.5) * 22.0);
      float sea = step(p.y + 0.01 * sin(p.x * 18.0 + uTime * 1.6), -0.56);
      mirage = mix(mirage, vec3(0.02, 0.05, 0.11) + vec3(0.55, 0.62, 0.75) * pow(0.5 + 0.5 * sin(p.x * 34.0 + p.y * 70.0 + uTime * 2.4), 6.0) * exp(-pow((p.x - 0.42) * 3.4, 2.0)), sea);
      float q = abs(p.x);
      float tier = step(-0.44, p.y) * step(p.y, -0.10) * step(q, 0.46 - floor((p.y + 0.44) / 0.1133) * 0.045);
      float within = step(-0.10, p.y) * step(p.y, 0.18) * step(q, 0.32);
      float shaft = abs(fract(p.x / 0.0775 + 0.5) - 0.5);
      float column = within * step(shaft, 0.21);
      float beam = step(0.18, p.y) * step(p.y, 0.25) * step(q, 0.345);
      float steps = step(0.25, p.y) * step(p.y, 0.49) * step(q, 0.33 - floor((p.y - 0.25) / 0.02) * 0.0225);
      float car = step(0.49, p.y) * step(p.y, 0.545) * step(q, 0.045) + step(0.545, p.y) * step(p.y, 0.585) * step(abs(q - 0.022), 0.012);
      vec3 marble = mix(vec3(0.34, 0.40, 0.56), vec3(0.94, 0.96, 1.0), smoothstep(-0.36, 0.30, p.x));
      mirage = mix(mirage, vec3(1.0, 0.56, 0.20) * (0.85 + 0.12 * sin(uTime * 5.0 + p.x * 20.0)), within);
      mirage = mix(mirage, marble * (0.94 + 0.06 * step(0.5, fract(p.y * 50.0))), max(max(tier, beam), max(max(steps, column), min(car, 1.0))));
      mirage = mix(mirage, vec3(0.10, 0.20, 0.44), step(0.20, p.y) * step(p.y, 0.23) * step(q, 0.34));
      float gate = step(-0.44, p.y) * step(length(vec2(p.x, max(p.y + 0.355, 0.0))), 0.055);
      mirage = mix(mirage, vec3(1.3, 0.70, 0.26), gate);
      vec3 energy = mix(vec3(0.62, 0.76, 1.0), vec3(1.0, 0.70, 0.36), irid);
    `
    : isOlympia
      ? `
      // A clearing storm, a rainbow, and the white temple with the golden god alight within it
      float grad = clamp(p.y * 0.5 + 0.5, 0.0, 1.0);
      vec3 mirage = mix(vec3(0.96, 0.62, 0.38), vec3(0.20, 0.25, 0.38), smoothstep(0.30, 0.66, grad));
      mirage *= 0.88 + 0.12 * sin(p.x * 5.0 + p.y * 9.0 + sin(p.y * 6.0 + uTime * 0.2) * 2.0);
      float bow = (length(p - vec2(0.0, -0.36)) - 0.80) / 0.075;
      mirage += 0.42 * exp(-pow(vec3(bow - 0.75, bow, bow + 0.75) * 1.7, vec3(2.0))) * step(-0.36, p.y);
      float grass = step(p.y, -0.36 + 0.012 * sin(p.x * 9.0));
      mirage = mix(mirage, vec3(0.16, 0.24, 0.10) + 0.05 * sin(p.x * 40.0 + p.y * 90.0), grass);
      float q = abs(p.x);
      float base = step(-0.42, p.y) * step(p.y, -0.34) * step(q, 0.60 - floor((p.y + 0.42) / 0.027) * 0.02);
      float beam = step(0.10, p.y) * step(p.y, 0.22) * step(q, 0.57);
      float gable = step(0.22, p.y) * step(p.y, 0.42 - q * 0.33);
      float within = step(-0.34, p.y) * step(p.y, 0.10) * step(q, 0.53);
      float shaft = abs(fract((p.x + 0.53) / 0.196 + 0.13) - 0.13);
      float column = within * step(min(shaft, 1.0 - shaft), 0.13);
      vec3 marble = mix(vec3(0.62, 0.56, 0.55), vec3(1.0, 0.90, 0.74), smoothstep(-0.5, 0.5, p.x));
      mirage = mix(mirage, vec3(0.10, 0.07, 0.06), within);
      float god = exp(-pow(length((p - vec2(0.0, -0.13)) * vec2(1.5, 0.75)) * 6.2, 2.0));
      mirage += vec3(1.5, 0.86, 0.28) * god * (1.1 + 0.12 * sin(uTime * 3.0));
      mirage = mix(mirage, marble, max(max(base, beam), max(gable, column)));
      mirage = mix(mirage, vec3(0.12, 0.22, 0.46), gable * step(p.y, 0.385 - q * 0.33) * step(0.245, p.y) * 0.85);
      mirage += vec3(1.3, 0.85, 0.3) * exp(-dot(p - vec2(0.0, 0.46), p - vec2(0.0, 0.46)) * 900.0);
      vec3 energy = mix(vec3(1.0, 0.80, 0.38), vec3(0.55, 0.75, 1.0), irid);
    `
    : isPharos
      ? `
      // Violet dusk, the three-tiered lighthouse and its beam turning over a dark sea
      float grad = clamp(p.y * 0.5 + 0.5, 0.0, 1.0);
      vec3 mirage = mix(vec3(1.0, 0.46, 0.20), vec3(0.16, 0.13, 0.34), smoothstep(0.34, 0.78, grad));
      float sunD = length((p - vec2(0.42, -0.24)) * vec2(1.0, 1.5));
      mirage += vec3(1.0, 0.56, 0.22) * exp(-sunD * sunD * 9.0);
      float sea = step(p.y + 0.012 * sin(p.x * 17.0 + uTime * 2.0), -0.36);
      mirage = mix(mirage, vec3(0.04, 0.09, 0.17) + vec3(0.55, 0.30, 0.14) * pow(0.5 + 0.5 * sin(p.x * 31.0 + p.y * 60.0 + uTime * 3.0), 4.0), sea);
      vec2 fire = p - vec2(-0.06, 0.50);
      float turn = uTime * 0.7, along = fire.x * cos(turn) + fire.y * 0.25;
      float ray = exp(-pow((fire.y + fire.x * 0.10 * sin(turn)) / (0.02 + abs(fire.x) * 0.10), 2.0)) * smoothstep(-0.1, 0.2, fire.x * sign(cos(turn))) * (0.25 + 0.75 * abs(cos(turn)));
      mirage += vec3(1.0, 0.78, 0.44) * ray * 0.7;
      float q = abs(p.x + 0.06);
      float tower = max(step(-0.40, p.y) * step(p.y, 0.10) * step(q, 0.150 - 0.05 * p.y), max(step(0.10, p.y) * step(p.y, 0.32) * step(q, 0.092), step(0.32, p.y) * step(p.y, 0.45) * step(q, 0.058)));
      tower = max(tower, step(-0.40, p.y) * step(p.y, -0.31) * step(q, 0.34));
      vec3 stone = mix(vec3(0.16, 0.11, 0.13), vec3(0.88, 0.52, 0.32), smoothstep(-0.12, 0.12, p.x + 0.06));
      float panes = step(0.72, fract((p.x + 0.06) * 21.0 + 0.36)) * step(0.62, fract(p.y * 13.0));
      mirage = mix(mirage, stone + vec3(1.0, 0.62, 0.2) * panes, tower);
      mirage += vec3(1.5, 0.80, 0.26) * exp(-dot(fire, fire) * 190.0) * (1.6 + 0.3 * sin(uTime * 9.0));
      vec3 energy = mix(vec3(1.0, 0.56, 0.24), vec3(0.50, 0.44, 1.0), irid);
    `
    : isGiza
      ? `
      // Golden-hour Saharan sky, gleaming white limestone Great Pyramid & electrum capstone
      float grad = clamp(p.y * 0.5 + 0.5, 0.0, 1.0);
      vec3 zenith = vec3(0.12, 0.32, 0.58);
      vec3 horizon = vec3(1.0, 0.74, 0.38);
      vec3 mirage = mix(horizon, zenith, smoothstep(0.28, 0.95, grad));
      float sunD = length(p - vec2(0.26, 0.24));
      mirage += vec3(1.0, 0.90, 0.54) * exp(-sunD * sunD * 9.0) * 1.05;
      // Desert dunes & turquoise Nile ribbon at base
      float dune = step(p.y, -0.28 + 0.03 * sin(p.x * 5.0));
      mirage = mix(mirage, vec3(0.86, 0.64, 0.36), dune);
      float nile = step(p.y, -0.44 + 0.014 * sin(p.x * 16.0 + uTime * 2.0));
      mirage = mix(mirage, vec3(0.08, 0.44, 0.56), nile);
      // Great Pyramid & companion pyramid silhouettes with sunlit/shaded faces
      float pyrH = max(0.0, 0.44 - abs(p.x + 0.02) * 0.92);
      float inPyr = step(-0.28, p.y) * step(p.y, -0.28 + pyrH);
      vec3 pyrCol = p.x > -0.02 ? vec3(0.98, 0.94, 0.84) : vec3(0.72, 0.64, 0.52);
      float capMask = inPyr * step(0.06, p.y);
      pyrCol = mix(pyrCol, vec3(1.0, 0.84, 0.36), capMask);
      float pyr2H = max(0.0, 0.28 - abs(p.x - 0.38) * 0.95);
      float inPyr2 = step(-0.28, p.y) * step(p.y, -0.28 + pyr2H);
      mirage = mix(mirage, vec3(0.82, 0.76, 0.66), inPyr2 * 0.90);
      mirage = mix(mirage, pyrCol, inPyr * 0.96);
      float apexGlow = exp(-pow(length(p - vec2(-0.02, 0.16)) * 10.0, 2.0));
      mirage += vec3(1.0, 0.90, 0.46) * apexGlow * 1.1;
      vec3 energy = mix(vec3(1.0, 0.80, 0.28), vec3(0.24, 0.84, 0.92), irid);
    `
      : `
      // Shimmering desert-gold & lapis sky panorama with terraced Hanging Gardens silhouette
      float grad = clamp(p.y * 0.5 + 0.5, 0.0, 1.0);
      vec3 azure = vec3(0.08, 0.34, 0.56);
      vec3 sunset = vec3(0.95, 0.68, 0.34);
      vec3 oasis = vec3(0.16, 0.46, 0.28);
      vec3 mirage = mix(sunset, azure, smoothstep(0.32, 0.95, grad));
      float wave = 0.018 * sin(p.x * 14.0 + uTime * 1.9);
      float terrace1 = step(p.y + wave, -0.22) * step(abs(p.x), 0.72);
      float terrace2 = step(p.y + wave, -0.02) * step(abs(p.x), 0.50);
      float terrace3 = step(p.y + wave, 0.16) * step(abs(p.x), 0.30);
      float gardenMask = max(terrace1, max(terrace2, terrace3));
      vec3 stoneGold = mix(vec3(0.88, 0.63, 0.32), oasis, 0.42 + 0.35 * sin(p.x * 22.0 + p.y * 12.0));
      mirage = mix(mirage, stoneGold, gardenMask * 0.88);
      float sunD = length(p - vec2(-0.22, 0.28));
      mirage += vec3(1.0, 0.85, 0.46) * exp(-sunD * sunD * 9.0) * 0.85;
      vec3 energy = mix(vec3(0.28, 0.92, 0.86), vec3(1.0, 0.78, 0.32), irid);
    `

  return new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uOpacity;
      varying vec2 vUv;

      float band(float r, float c, float w) {
        float d = (r - c) / w;
        return exp(-d * d);
      }

      void main() {
        vec2 p = (vUv * 2.0 - 1.0) * 1.18;
        float r = length(p);
        float angle = atan(p.y, p.x);
        float ripple = 0.015 * sin(angle * 7.0 + uTime * 2.0) + 0.009 * sin(angle * 13.0 - uTime * 2.6);
        float w = r + ripple;
        float inside = 1.0 - smoothstep(0.86, 0.96, w);
        float irid = 0.5 + 0.5 * sin(angle * 4.0 + uTime * 1.1);

        ${silhouetteGLSL}

        float mainRim = band(w, 0.94, 0.025);
        float outerGlow = band(w, 0.99, 0.098);
        float sparks = pow(max(0.0, cos(angle * 20.0 - uTime * 1.5)), 16.0) * band(r, 1.03, 0.030);

        vec3 col = mix(energy, mirage, inside) + energy * (mainRim * 1.5 + outerGlow * 0.6) + vec3(1.0, 0.96, 0.80) * sparks * 1.25;
        float alpha = clamp(inside * 0.84 + mainRim * 0.96 + outerGlow * 0.48 + sparks * 0.72, 0.0, 1.0) * uOpacity;
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  })
}

function createBeamMaterial(style, sharedTime) {
  const primaryHex = style === 'rhodes' ? '#38c8ff' : style === 'giza' ? '#ffcf54' : style === 'pharos' ? '#ff8f4a' : style === 'olympia' ? '#ffd98a' : style === 'mausoleum' ? '#b8d0ff' : style === 'artemis' ? '#ffc4d4' : '#3ee6d2'
  const accentHex = style === 'rhodes' ? '#ffd166' : style === 'giza' ? '#24b4cc' : style === 'pharos' ? '#7a6cff' : style === 'olympia' ? '#7fb4ff' : style === 'mausoleum' ? '#ffb45e' : style === 'artemis' ? '#a6e08c' : '#ffbf47'
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: sharedTime,
      uOpacity: { value: 1 },
      uPrimary: { value: new THREE.Color(primaryHex) },
      uAccent: { value: new THREE.Color(accentHex) },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewPos;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mv.xyz;
        vNormal = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uOpacity;
      uniform vec3 uPrimary;
      uniform vec3 uAccent;
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewPos;
      void main() {
        float facing = pow(abs(dot(normalize(vNormal), normalize(vViewPos))), 0.65);
        float ribbons = 0.55 + 0.45 * sin(vUv.x * 25.1327 + vUv.y * 10.0 - uTime * 2.4);
        float rise = 0.65 + 0.35 * sin(vUv.y * 18.0 - uTime * 3.1);
        float vertical = smoothstep(0.0, 0.08, vUv.y) * (1.0 - smoothstep(0.84, 1.0, vUv.y));
        vec3 col = mix(uPrimary, uAccent, 0.45 + 0.45 * sin(vUv.y * 6.28 - uTime * 1.4));
        float alpha = facing * ribbons * rise * vertical * 0.24 * uOpacity;
        if (alpha < 0.005) discard;
        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  })
}

function buildPortalAssembly(config, style, sharedTime) {
  const holder = new THREE.Group()
  holder.name = `${style}-portal-assembly`
  holder.visible = false

  // 1. Upper Sky Mirage Portal (matches high-altitude sky gate)
  const skyHolder = new THREE.Group()
  skyHolder.rotation.x = config.tilt
  holder.add(skyHolder)

  const discMat = createPortalDiscMaterial(style, sharedTime)
  const skyDiscGeo = new THREE.PlaneGeometry(config.radiusX * 2.35, config.radiusY * 2.35)
  const skyDisc = new THREE.Mesh(skyDiscGeo, discMat)
  skyDisc.frustumCulled = false
  skyDisc.renderOrder = 4
  skyHolder.add(skyDisc)

  const ringMat = new THREE.MeshStandardMaterial({
    color: style === 'rhodes' ? '#f7c95c' : '#f4c65c',
    metalness: 0.90,
    roughness: 0.22,
    emissive: style === 'rhodes' ? '#6a4408' : '#6e430c',
    emissiveIntensity: 0.65,
    transparent: true,
    opacity: 1,
  })
  const outerGeo = new THREE.TorusGeometry(config.radiusX * 0.98, 1.35, 12, 64)
  const innerGeo = new THREE.TorusGeometry(config.radiusX * 0.90, 0.62, 10, 56)
  const outerRing = new THREE.Mesh(outerGeo, ringMat)
  const innerRing = new THREE.Mesh(innerGeo, ringMat)
  const aspectY = config.radiusY / config.radiusX
  outerRing.scale.set(1, aspectY, 1)
  innerRing.scale.set(1, aspectY, 1)
  outerRing.frustumCulled = false
  innerRing.frustumCulled = false
  skyHolder.add(outerRing, innerRing)

  // 2. Lower Ground / Harbor Accessible Mirage Archway (always visible even on foot or low flight!)
  const lowRadiusX = config.lowRadiusX ?? 28
  const lowRadiusY = config.lowRadiusY ?? 24
  const lowHeightOffset = (config.lowGateHeight ?? 26) - config.gateHeight
  const lowHolder = new THREE.Group()
  lowHolder.position.y = lowHeightOffset
  if (config.lowEast) { lowHolder.position.x = config.lowEast; lowHolder.rotation.y = Math.PI / 2 }
  holder.add(lowHolder)

  const lowDiscGeo = new THREE.PlaneGeometry(lowRadiusX * 2.3, lowRadiusY * 2.3)
  const lowDisc = new THREE.Mesh(lowDiscGeo, discMat)
  lowDisc.frustumCulled = false
  lowDisc.renderOrder = 4
  lowHolder.add(lowDisc)

  const lowRingGeo = new THREE.TorusGeometry(lowRadiusX * 0.97, 0.95, 10, 52)
  const lowRing = new THREE.Mesh(lowRingGeo, ringMat)
  lowRing.scale.set(1, lowRadiusY / lowRadiusX, 1)
  lowRing.frustumCulled = false
  lowHolder.add(lowRing)

  // 3. Shimmering Ground-to-Sky Mirage Vortex Pillar connecting ground -> lower gate -> sky portal
  const beamHeight = config.gateHeight + 45
  const beamGeo = new THREE.CylinderGeometry(16, 26, beamHeight, 24, 1, true)
  const beamMat = createBeamMaterial(style, sharedTime)
  const beam = new THREE.Mesh(beamGeo, beamMat)
  beam.position.y = -config.gateHeight + beamHeight * 0.5 - 6
  beam.frustumCulled = false
  beam.renderOrder = 3
  holder.add(beam)

  // Ground halo ring right over the ruins / harbor entrance
  const haloGeo = new THREE.TorusGeometry(30, 0.85, 8, 48)
  haloGeo.rotateX(Math.PI / 2)
  const halo = new THREE.Mesh(haloGeo, ringMat)
  halo.position.set(config.lowEast ?? 0, -config.gateHeight + 2.5, 0)
  halo.frustumCulled = false
  holder.add(halo)

  return {
    style,
    config,
    holder,
    outerRing,
    innerRing,
    lowRing,
    halo,
    discMat,
    ringMat,
    beamMat,
    geometries: [skyDiscGeo, outerGeo, innerGeo, lowDiscGeo, lowRingGeo, beamGeo, haloGeo],
    materials: [discMat, ringMat, beamMat],
  }
}

// Always-visible Three.js Real-World Sky + Ground Mirage Portals for every Ancient Wonder.
// Works seamlessly over both Google Maps Photorealistic 3D AND Open Scenery!
export class WonderSkyPortals {
  constructor() {
    this.root = new THREE.Group()
    this.root.name = 'wonder-sky-portals'
    this.root.visible = false

    this.sharedTime = { value: 0 }
    this.portals = {
      babylon: buildPortalAssembly(BABYLON, 'babylon', this.sharedTime),
      rhodes: buildPortalAssembly(RHODES, 'rhodes', this.sharedTime),
      giza: buildPortalAssembly(GIZA, 'giza', this.sharedTime),
      pharos: buildPortalAssembly(PHAROS, 'pharos', this.sharedTime),
      olympia: buildPortalAssembly(OLYMPIA, 'olympia', this.sharedTime),
      mausoleum: buildPortalAssembly(MAUSOLEUM, 'mausoleum', this.sharedTime),
      artemis: buildPortalAssembly(ARTEMIS, 'artemis', this.sharedTime),
    }
    for (const portal of Object.values(this.portals)) {
      this.root.add(portal.holder)
    }

    this.fpScene = new THREE.Scene()
    this.fpScene.add(new THREE.HemisphereLight(0xfff1d4, 0x7c5d3a, 2.2))
    const fpSun = new THREE.DirectionalLight(0xffe0a6, 2.4)
    fpSun.position.set(-40, 70, 50)
    this.fpScene.add(fpSun)
    this.fpCamera = new THREE.PerspectiveCamera(45, 1, 0.3, 4500)
    this.fpTarget = new THREE.Vector3()
    this.active = false
  }

  update(dt, { inRealm = false, worldView = null, portalAltitudes = null, paused = false } = {}) {
    if (!paused) this.sharedTime.value += dt
    if (inRealm || !worldView || !portalAltitudes) {
      this.active = false
      this.root.visible = false
      return false
    }

    const t = this.sharedTime.value
    const lonMeters = METERS_PER_DEG_LAT * Math.max(0.05, Math.cos(worldView.lat * Math.PI / 180))
    let anyVisible = false

    for (const [key, portal] of Object.entries(this.portals)) {
      const portalAltitude = portalAltitudes[key]
      if (!Number.isFinite(portalAltitude)) {
        portal.holder.visible = false
        continue
      }
      const { config } = portal
      const dEast = wrappedLonDelta(config.lon, worldView.lon) * lonMeters
      const dNorth = (config.lat - worldView.lat) * METERS_PER_DEG_LAT
      const dAlt = portalAltitude - worldView.altitude
      const distance = Math.hypot(dEast, dNorth, dAlt)

      if (!Number.isFinite(distance) || distance > VISIBLE_RANGE) {
        portal.holder.visible = false
        continue
      }

      const fade = 1 - THREE.MathUtils.smoothstep(distance, VISIBLE_RANGE * 0.72, VISIBLE_RANGE)
      portal.discMat.uniforms.uOpacity.value = fade
      portal.beamMat.uniforms.uOpacity.value = fade
      portal.ringMat.opacity = fade
      portal.outerRing.rotation.z = t * 0.16
      portal.innerRing.rotation.z = -t * 0.28
      portal.lowRing.rotation.z = -t * 0.22
      portal.halo.rotation.z = t * 0.14

      const curvatureDrop = (dEast * dEast + dNorth * dNorth) / EARTH_DIAMETER
      portal.holder.position.set(dEast, dAlt - curvatureDrop, -dNorth)
      portal.holder.visible = fade > 0.01
      if (portal.holder.visible) anyVisible = true
    }

    this.active = anyVisible
    this.root.visible = anyVisible
    return anyVisible
  }

  mountInChaseScene(chaseScene, footLevel, bodyHeading) {
    if (this.root.parent !== chaseScene) chaseScene.add(this.root)
    this.root.position.set(0, footLevel, 0)
    this.root.rotation.set(0, bodyHeading, 0)
  }

  renderFirstPerson(renderer, aspect, worldView) {
    if (!this.active || !worldView) return
    if (this.root.parent !== this.fpScene) this.fpScene.add(this.root)
    this.root.position.set(0, 0, 0)
    this.root.rotation.set(0, 0, 0)
    this.fpCamera.aspect = aspect
    this.fpCamera.fov = Math.max(10, Math.min(120, worldView.fov || 45))
    this.fpCamera.updateProjectionMatrix()
    this.fpCamera.position.fromArray(worldView.position)
    this.fpCamera.up.fromArray(worldView.up)
    this.fpTarget.fromArray(worldView.direction).add(this.fpCamera.position)
    this.fpCamera.lookAt(this.fpTarget)
    renderer.render(this.fpScene, this.fpCamera)
  }

  dispose() {
    this.root.removeFromParent()
    for (const portal of Object.values(this.portals)) {
      for (const g of portal.geometries) g.dispose()
      for (const m of portal.materials) m.dispose()
    }
  }
}
