import { Material } from 'cesium'

const groundNoise = `
vec3 groundGrid(vec3 toEye) {
  // Reduce the large ECEF origin before adding the local coordinates. A
  // periodic grid keeps the pattern continuous as the camera crosses a seam.
  vec3 position = mod(czm_viewerPositionWC, 128.0) - czm_inverseViewRotation * toEye;
  return position;
}
float groundHash(vec3 p, float size) {
  vec3 bits = mod(p, size);
  bits = fract(bits * vec3(0.1031, .11369, .13787));
  bits += dot(bits, bits.yzx + 19.19);
  return fract((bits.x + bits.y) * bits.z);
}
float fineGround(vec3 p, float frequency) {
  vec3 q = p * frequency;
  vec3 cell = floor(q);
  vec3 f = fract(q);
  f = f * f * (3.0 - 2.0 * f);
  float period = 128.0 * frequency;
  float a = mix(groundHash(cell, period), groundHash(cell + vec3(1, 0, 0), period), f.x);
  float b = mix(groundHash(cell + vec3(0, 1, 0), period), groundHash(cell + vec3(1, 1, 0), period), f.x);
  float c = mix(groundHash(cell + vec3(0, 0, 1), period), groundHash(cell + vec3(1, 0, 1), period), f.x);
  float d = mix(groundHash(cell + vec3(0, 1, 1), period), groundHash(cell + vec3(1, 1, 1), period), f.x);
  float footprint = length(fwidth(q));
  return mix(mix(mix(a, b, f.y), mix(c, d, f.y), f.z), .5, smoothstep(.3, .9, footprint));
}`

export function createGroundDetail() {
  return new Material({
    fabric: {
      type: 'EarthZoomiesTerrainGrain',
      uniforms: { grainStrength: .82, haze: 0 },
      source: `${groundNoise}
czm_material czm_getMaterial(czm_materialInput surfaceInput) {
  czm_material m = czm_getDefaultMaterial(surfaceInput);
  vec3 toEye = surfaceInput.positionToEyeEC;
  float range = length(toEye);
  m.alpha = 0.0;
  if (range > 145.0 && haze > 0.0) {
    // Match the air in a prepared place, so mountains behind it stay behind it.
    m.diffuse = vec3(.63, .72, .82);
    m.alpha = haze * .88 * (1.0 - exp(-(range - 145.0) * .000085));
    return m;
  }
  if (range > 145.0 || surfaceInput.height < .035) return m;
  vec3 point = groundGrid(toEye);
  float grain = fineGround(point, 22.0) * .25 + fineGround(point, 8.5) * .50 + fineGround(point, 2.2) * .25 - .5;
  m.diffuse = mix(vec3(.07, .07, .062), vec3(.89, .89, .86), step(0.0, grain));
  m.alpha = abs(grain) * grainStrength * (1.0 - smoothstep(22.0, 145.0, range));
  return m;
}`,
    },
    translucent: true,
  })
}
