import * as THREE from 'three';

// His parachute: a ram-air canopy of nine cells on four groups of lines. The cloth is worked out
// again every frame from a few dials (how far the lines ran out, how far each cell filled, how far it
// fell together), so it can open, breathe, be cut away and settle on the ground with one shader.
//
// Everything here is in metres around the point between his feet: x east, y up, z south.

const { clamp, lerp, smoothstep } = THREE.MathUtils;
const ease = (from, to, value) => smoothstep(value, from, to);
const METERS_PER_DEGREE = 111_195;

const CELLS = 9;
const ACROSS = CELLS * 4;
const TOP_ROWS = 10;
const LOW_ROWS = 7;
const RIB_ROWS = 6;
const REACH = 6.1; // from his shoulders to the cloth
const HALF_SPAN = 4.3;
const CHORD = 3.0;
const COLUMN = { top: 0, low: 1, rib: 2, slider: 3, drogue: 4 };
const LIFE = { cut: 9, landed: 14 };

const UP = new THREE.Vector3(0, 1, 0);

const clothHead = `
  varying vec3 vCloth; varying vec3 vSpot;
  float chuteHash(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
  float chuteNoise(vec3 p) {
    vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(chuteHash(i), chuteHash(i + vec3(1,0,0)), f.x), mix(chuteHash(i + vec3(0,1,0)), chuteHash(i + vec3(1,1,0)), f.x), f.y),
      mix(mix(chuteHash(i + vec3(0,0,1)), chuteHash(i + vec3(1,0,1)), f.x), mix(chuteHash(i + vec3(0,1,1)), chuteHash(i + vec3(1,1,1)), f.x), f.y), f.z);
  }`;

const linear = hex => { const { r, g, b } = new THREE.Color(hex); return `vec3(${[r, g, b].map(v => v.toFixed(4)).join(', ')})`; };

function clothMaterial() {
  const uniforms = { fray: { value: 0 } };
  const material = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: .62, metalness: 0 });
  material.customProgramCacheKey = () => 'parachute';
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 cloth; varying vec3 vCloth; varying vec3 vSpot;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCloth = cloth; vSpot = vec3(cloth.xy * vec2(1.0, 3.2), cloth.z * 9.0);');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform float fray;${clothHead}`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        {
          float bits = chuteNoise(vSpot * 5.0) * .7 + chuteNoise(vSpot * 17.0) * .3;
          if (bits < fray * 1.1 - .05) discard;
          float cell = floor(clamp(vCloth.x, 0.0, ${(CELLS - .001).toFixed(3)})), side = abs(cell - ${(CELLS - 1) / 2}.0), along = vCloth.y;
          vec3 navy = ${linear('#22304f')}, orange = ${linear('#d8571c')}, cream = ${linear('#eadfc4')};
          vec3 dye = side > 3.5 ? navy : side > 2.5 ? cream : orange;
          // A navy hem and a cream band run across the orange cells.
          float hem = smoothstep(.835, .84, along), band = smoothstep(.755, .76, along) * (1.0 - hem);
          if (side < 2.5) dye = mix(mix(dye, cream, band), navy, hem);
          float kind = floor(vCloth.z + .5);
          if (kind > 1.5) dye = kind < 2.5 ? cream * .8 : kind < 3.5 ? navy : orange;
          // Seams along the ribs, stitching across, and the little squares of the weave.
          float near = min(fract(vCloth.x), 1.0 - fract(vCloth.x)), wide = fwidth(vCloth.x);
          float seam = kind < 1.5 ? 1.0 - smoothstep(.018, .018 + max(wide, .012), near) : 0.0;
          vec2 weave = abs(fract(vCloth.xy * vec2(38.0, 118.0)) - .5);
          float clear = 1.0 - smoothstep(.12, .45, max(fwidth(vCloth.x * 38.0), fwidth(vCloth.y * 118.0)));
          float thread = smoothstep(.40, .48, max(weave.x, weave.y)) * clear;
          diffuseColor.rgb = dye * (1.0 - .34 * seam - .13 * thread) * (.93 + .13 * chuteNoise(vSpot * 1.7));
        }`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        #if NUM_DIR_LIGHTS > 0
          // Thin cloth: sun on the far side glows through.
          reflectedLight.directDiffuse += diffuseColor.rgb * mix(vec3(1.0), diffuseColor.rgb, .45) * directionalLights[0].color
            * max(0.0, -dot(normal, directionalLights[0].direction)) * RECIPROCAL_PI * .8;
        #endif`);
  };
  return { material, uniforms };
}

function lineMaterial(view) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    uniforms: { view, shade: { value: 1 }, fray: { value: 0 } },
    vertexShader: `
      attribute vec3 other; attribute vec2 shape; uniform vec2 view; varying float vInk; varying float vStrap;
      void main() {
        vec4 here = projectionMatrix * modelViewMatrix * vec4(position, 1.0), there = projectionMatrix * modelViewMatrix * vec4(other, 1.0);
        vec2 along = (there.xy / max(there.w, .05) - here.xy / max(here.w, .05)) * view;
        along /= max(length(along), 1e-4);
        float size = abs(shape.y) * projectionMatrix[1][1] * view.y * .5 / max(here.w, .05), drawn = max(size, 1.15);
        vInk = min(1.0, .24 + size / drawn * .76);
        vStrap = step(.01, abs(shape.y));
        here.xy += vec2(-along.y, along.x) * shape.x * drawn / view * here.w;
        // A line that passes beside the lens would smear across the picture.
        gl_Position = min(here.w, there.w) < .4 ? vec4(2.0, 2.0, 2.0, 1.0) : here;
      }`,
    fragmentShader: `
      uniform float shade, fray; varying float vInk; varying float vStrap;
      void main() {
        gl_FragColor = vec4(mix(vec3(.70, .68, .62), vec3(.022, .032, .062), vStrap) * shade, vInk * (1.0 - fray));
        #include <colorspace_fragment>
      }`,
  });
}

function clothGeometry() {
  const spots = [], index = [];
  const spot = (kind, cell, along, extra = 0) => spots.push({ kind, cell, along, extra }) - 1;
  const sheet = (rows, columns, make) => {
    const start = spots.length;
    for (let r = 0; r <= rows; r++) for (let c = 0; c <= columns; c++) make(r / rows, c / columns);
    for (let r = 0; r < rows; r++) for (let c = 0; c < columns; c++) {
      const a = start + r * (columns + 1) + c, b = a + columns + 1;
      index.push(a, b, a + 1, a + 1, b, b + 1);
    }
  };
  sheet(TOP_ROWS, ACROSS, (v, u) => spot(COLUMN.top, u * CELLS, v ** 1.5));
  sheet(LOW_ROWS, ACROSS, (v, u) => spot(COLUMN.low, u * CELLS, .035 + .965 * v));
  for (let rib = 0; rib <= CELLS; rib++) sheet(RIB_ROWS, 1, (v, side) => spot(COLUMN.rib, rib, v ** 1.4, side));
  sheet(2, 2, (v, u) => spot(COLUMN.slider, u, v));
  sheet(2, 10, (v, u) => spot(COLUMN.drogue, u, v));
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(spots.length * 3), 3).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(spots.length * 3), 3).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('cloth', new THREE.BufferAttribute(new Float32Array(spots.flatMap(s => [s.cell, s.along, s.kind])), 3));
  geometry.setIndex(index);
  return { geometry, spots };
}

/** One canopy with its lines: either over his head, or let go and on its own in the world. */
class Canopy {
  constructor(view) {
    this.group = new THREE.Group();
    this.group.visible = false;
    const { geometry, spots } = clothGeometry();
    const { material, uniforms } = clothMaterial();
    this.spots = spots;
    this.dye = uniforms;
    this.cloth = new THREE.Mesh(geometry, material);

    // Four rows of lines come together in pairs, then run to a front and a rear strap on each shoulder.
    this.lines = [];
    const line = (from, to, width = .0045) => this.lines.push({ from, to, width });
    const cloth = (rib, along) => ({ rib, along });
    for (let rib = 0; rib <= CELLS; rib++) {
      const side = rib * 2 < CELLS ? 0 : 1;
      for (const [rear, rows] of [[0, [.05, .30]], [1, [.56, .80]]]) {
        const knot = { knot: rows.map(along => cloth(rib, along)), strap: side * 2 + rear };
        for (const along of rows) line(cloth(rib, along), knot);
        line(knot, { strap: side * 2 + rear });
      }
    }
    for (const [hand, ribs] of [[0, [0, 1, 2.5, 4]], [1, [5, 6.5, 8, 9]]]) {
      const knot = { knot: ribs.map(rib => cloth(rib, 1)), hand, high: .3 };
      for (const rib of ribs) line(cloth(rib, 1), knot);
      line(knot, { hand });
    }
    for (let strap = 0; strap < 4; strap++) line({ strap }, { shoulder: strap }, .034);
    line(cloth(4.5, .3), { drogue: true }, .012);
    const count = this.lines.length;
    this.ribbon = new THREE.BufferGeometry();
    for (const name of ['position', 'other']) this.ribbon.setAttribute(name, new THREE.BufferAttribute(new Float32Array(count * 12), 3).setUsage(THREE.DynamicDrawUsage));
    this.ribbon.setAttribute('shape', new THREE.BufferAttribute(new Float32Array(this.lines.flatMap(({ width }) => [1, width, -1, width, -1, width, 1, width])), 2));
    this.ribbon.setIndex(this.lines.flatMap((_, i) => [0, 1, 2, 2, 1, 3].map(k => i * 4 + k)));
    this.cords = new THREE.Mesh(this.ribbon, lineMaterial(view));
    for (const mesh of [this.cloth, this.cords]) {
      mesh.frustumCulled = false;
      this.group.add(mesh);
    }
    this.hang = new THREE.Quaternion();
    this.spin = new THREE.Quaternion();
    this.straps = [0, 1, 2, 3].map(() => new THREE.Vector3());
    this.shoulders = [0, 1].map(() => new THREE.Vector3());
    this.hands = [0, 1].map(() => new THREE.Vector3());
    this.point = new THREE.Vector3();
    this.far = new THREE.Vector3();
    this.near = new THREE.Vector3();
    this.drogue = new THREE.Vector3();
    this.gust = Math.random() * 40;
  }

  /** Where a point of the cloth is, before it hangs from anything: x along the span, y away from him, -z ahead. */
  shape(kind, cell, along, extra, out) {
    const { time, fill, run, slump, brakes } = this;
    const u = cell / CELLS * 2 - 1, wide = Math.abs(u);
    // The middle cells catch the air first.
    const spread = lerp(.05, 1, ease(.10 + .22 * wide, .62 + .30 * wide, fill)) * (1 - slump * .3);
    const chord = lerp(.12, 1, ease(.10, .5, fill)) * (1 - slump * .16);
    const air = ease(.35, .95, fill) * (1 - slump);
    const loose = 1 - air;
    const rise = (1 - along) ** .62;
    const bulge = Math.abs(Math.sin(cell * Math.PI));
    let lift = 0;
    if (kind === COLUMN.top || (kind === COLUMN.rib && extra > .5)) lift = CHORD * (.055 + .085 * Math.sin(Math.PI * along ** .55)) * rise * lerp(.15, 1, air) + bulge * .17 * (1 - .6 * along) * air;
    else lift = -CHORD * .03 * rise * lerp(.3, 1, air) - bulge * .075 * (1 - along) * air;
    const strain = brakes[u < 0 ? 0 : 1] * wide;
    lift -= strain * .75 * Math.max(0, along - .62) ** 1.4 * 2.4;
    // Cloth is never still: a shiver over the full canopy, wild flapping while it is not.
    const shiver = (.012 + .16 * loose) * (.35 + along);
    lift += shiver * Math.sin(along * 9 - time * (13 + 9 * loose) + cell * 2.3 + this.gust);
    const angle = u * HALF_SPAN / REACH, long = REACH * lerp(.1, 1, run);
    const flap = loose * .22 * Math.sin(cell * 4.1 + time * 17 + along * 5);
    const r = long + lift;
    out.set(
      r * Math.sin(angle) * spread + flap * .7,
      lerp(r, r * Math.cos(angle), spread) + (1 - chord) * along * CHORD * .85 + flap * .4,
      ((along - .34) * CHORD - bulge * .10 * (1 - along) ** 6 * air) * chord + loose * .24 * Math.sin(cell * Math.PI * 2.0) + flap * .5,
    );
    return out;
  }

  /** Hangs a point in the world, and lays it down on the floor when it gets there. */
  place(out, seed) {
    out.applyQuaternion(this.hang).add(this.group.userData.root);
    if (this.floor > -500) {
      const height = out.y - this.floor;
      const crumple = .03 + .15 * (.5 + .5 * Math.sin(seed * 12.9 + out.x * 3.1)) * (.5 + .5 * Math.sin(seed * 4.3 + out.z * 2.7));
      const flat = crumple + Math.max(0, height) * .05;
      out.y = this.floor + Math.max(Math.min(height, crumple), lerp(height, flat, this.slump * this.settled));
      if (out.y < this.floor + .015) out.y = this.floor + crumple;
    }
    return out;
  }

  end(at, out) {
    const { point } = this;
    if (at.rib !== undefined) return this.place(this.shape(COLUMN.low, at.rib, at.along, 0, out), at.rib);
    if (at.knot) {
      out.set(0, 0, 0);
      for (const one of at.knot) out.add(this.place(this.shape(COLUMN.low, one.rib, one.along, 0, point), one.rib));
      out.divideScalar(at.knot.length);
      return out.lerp(at.hand === undefined ? this.straps[at.strap] : this.hands[at.hand], at.high ?? .46);
    }
    if (at.hand !== undefined) return out.copy(this.hands[at.hand]);
    if (at.strap !== undefined) return out.copy(this.straps[at.strap]);
    if (at.drogue) return out.copy(this.drogue);
    return out.copy(this.shoulders[at.shoulder >> 1]).add(point.set((at.shoulder >> 1 ? 1 : -1) * .02, 0, at.shoulder % 2 ? .04 : -.04).applyQuaternion(this.hang));
  }

  build() {
    const { spots, cloth, near, far } = this;
    const { root } = this.group.userData;
    // The straps leave his shoulders for the lines.
    for (let i = 0; i < 4; i++) {
      this.straps[i].set((i >> 1 ? 1 : -1) * lerp(.10, .30, ease(.2, .8, this.fill)), .62 * lerp(.3, 1, this.run), i % 2 ? .10 : -.10)
        .applyQuaternion(this.hang).add(root);
      if (this.floor > -500) this.straps[i].y = Math.max(this.straps[i].y, this.floor + .03);
    }
    this.end({ rib: 4.5, along: .3 }, far);
    this.drogue.set(.2 * Math.sin(this.time * 5), .9, 2.1).applyQuaternion(this.hang).multiplyScalar(lerp(1, .5, this.slump)).add(far);
    if (this.floor > -500) this.drogue.y = Math.max(this.drogue.y, this.floor + .08);

    const position = cloth.geometry.attributes.position;
    for (let i = 0; i < spots.length; i++) {
      const { kind, cell, along, extra } = spots[i];
      if (kind === COLUMN.slider) {
        // It keeps the lines together at first, and slides down them as the canopy fills.
        const slid = ease(.25, .95, this.fill), size = lerp(.16, .40, slid);
        near.set((cell - .5) * size * 1.5, lerp(REACH * .92 * lerp(.1, 1, this.run), .72, slid) + .05 * Math.sin(this.time * 21 + along * 5), (along - .5) * size)
          .applyQuaternion(this.hang).add(root);
        if (this.floor > -500) near.y = Math.max(near.y, this.floor + .04);
      } else if (kind === COLUMN.drogue) {
        const turn = cell * Math.PI * 2, r = .36 * Math.sin(along * Math.PI * .55);
        near.set(Math.cos(turn) * r, .26 * Math.cos(along * Math.PI * .5), Math.sin(turn) * r).applyQuaternion(this.hang).add(this.drogue);
      } else this.place(this.shape(kind, cell, along, extra, near), cell + along * 1.7);
      position.setXYZ(i, near.x, near.y, near.z);
    }
    position.needsUpdate = true;
    cloth.geometry.computeVertexNormals();

    const { position: here, other } = this.ribbon.attributes;
    for (let i = 0; i < this.lines.length; i++) {
      this.end(this.lines[i].from, near);
      this.end(this.lines[i].to, far);
      if (this.floor > -500) { near.y = Math.max(near.y, this.floor + .03); far.y = Math.max(far.y, this.floor + .03); }
      for (let k = 0; k < 4; k++) {
        const [a, b] = k < 2 ? [near, far] : [far, near];
        here.setXYZ(i * 4 + k, a.x, a.y, a.z);
        other.setXYZ(i * 4 + k, b.x, b.y, b.z);
      }
    }
    here.needsUpdate = true;
    other.needsUpdate = true;
  }

  dispose() {
    this.cloth.geometry.dispose();
    this.cloth.material.dispose();
    this.ribbon.dispose();
    this.cords.material.dispose();
  }
}

export class Parachute {
  constructor() {
    this.root = new THREE.Group();
    this.root.name = 'parachute';
    this.view = { value: new THREE.Vector2(1280, 720) };
    this.canopies = [0, 1, 2].map(() => {
      const canopy = new Canopy(this.view);
      canopy.group.userData.root = new THREE.Vector3();
      this.root.add(canopy.group);
      return canopy;
    });
    this.live = null;
    this.count = 0;
    this.tilt = new THREE.Vector2(); // how far the canopy leans from straight above him: sideways, ahead
    this.tiltSpeed = new THREE.Vector2();
    this.air = new THREE.Vector3();
    this.turn = new THREE.Quaternion();
    this.lean = new THREE.Quaternion();
    this.euler = new THREE.Euler();

    // From his own eyes the canopy needs the camera of the world, like the water does.
    this.scene = new THREE.Scene();
    this.scene.add(new THREE.HemisphereLight(0xcbe4ff, 0x4b5244, .94));
    this.sun = new THREE.DirectionalLight(0xfff1d6, 2.25);
    this.sun.position.set(-48, 86, 54);
    this.scene.add(this.sun);
    this.camera = new THREE.PerspectiveCamera(45, 1, .1, 650);
    this.target = new THREE.Vector3();
  }

  get visible() { return this.canopies.some(({ group }) => group.visible); }

  /** Makes every canopy drawable, for a first pass behind the title screen. */
  pose() {
    for (const canopy of this.canopies) {
      Object.assign(canopy, { time: 0, fill: 1, run: 1, slump: 0, settled: 0, brakes: [0, 0], floor: -1000 });
      canopy.build();
    }
  }

  clear() {
    for (const canopy of this.canopies) canopy.group.visible = false;
    this.live = null;
  }

  /**
   * @param {object} state mode, chute (how far it opened), chuteCount, turnRate, brakes, liftInput, velocity
   *   (east, up, south), worldView, heightAboveSurface, sampleFloor
   * @param {THREE.Vector3[]} shoulders and hands: where the lines end, in this frame
   */
  update(dt, state, shoulders, hands) {
    const { worldView } = state, under = state.mode === 'chute';
    if (!worldView) { this.clear(); return false; }
    if (under && (!this.live || state.chuteCount !== this.count)) this.open(state);
    this.count = state.chuteCount;
    if (!under && this.live) this.release(state);

    if (this.live) {
      const canopy = this.live, { velocity } = state;
      canopy.age += dt;
      canopy.time += dt;
      canopy.fill = state.chute;
      canopy.run = ease(0, .24, state.chute);
      const pull = state.turnRate;
      canopy.brakes[0] += (clamp(state.brakes + Math.max(0, -pull) * .7, 0, 1) - canopy.brakes[0]) * (1 - Math.exp(-dt * 6));
      canopy.brakes[1] += (clamp(state.brakes + Math.max(0, pull) * .7, 0, 1) - canopy.brakes[1]) * (1 - Math.exp(-dt * 6));
      // It trails straight behind his path at first. Full, it swings to the place over his head and a little past it.
      const steady = ease(.2, .8, state.chute);
      this.air.copy(velocity).negate();
      if (this.air.lengthSq() < 1) this.air.copy(UP);
      this.air.normalize().lerp(UP, steady).normalize();
      const goalSide = -pull * .30, goalAhead = clamp(state.ahead * .012 - state.brakes * .12, -.2, .25);
      const steps = Math.ceil(dt * 90);
      for (let i = 0; i < steps; i++) {
        const h = dt / steps;
        this.tiltSpeed.x += ((goalSide - this.tilt.x) * 9 - this.tiltSpeed.x * 2.3) * h;
        this.tiltSpeed.y += ((goalAhead - this.tilt.y) * 9 - this.tiltSpeed.y * 2.1) * h;
        this.tilt.x += this.tiltSpeed.x * h;
        this.tilt.y += this.tiltSpeed.y * h;
      }
      this.turn.setFromAxisAngle(UP, -worldView.bodyHeading);
      this.lean.setFromEuler(this.euler.set(-this.tilt.y, 0, this.tilt.x));
      canopy.hang.setFromUnitVectors(UP, this.air).multiply(this.turn).multiply(this.lean);
      shoulders.forEach((spot, i) => canopy.shoulders[i].copy(spot));
      hands.forEach((spot, i) => canopy.hands[i].copy(spot));
      canopy.group.userData.root.addVectors(shoulders[0], shoulders[1]).multiplyScalar(.5);
      canopy.floor = -1000;
      canopy.build();
    }
    for (const canopy of this.canopies) if (canopy.group.visible && canopy !== this.live) this.drift(canopy, dt, state);
    return this.visible;
  }

  open(state) {
    // The one that was let go longest ago gives up its place.
    if (this.live) this.release(state);
    const canopy = this.canopies.reduce((best, one) => !one.group.visible ? (best?.group.visible === false ? best : one) : best?.group.visible === false ? best : !best || one.gone > best.gone ? one : best, null);
    Object.assign(canopy, { age: 0, time: 0, fill: 0, run: 0, slump: 0, settled: 0, gone: 0, floor: -1000, brakes: [0, 0], landed: false });
    canopy.dye.fray.value = 0;
    canopy.cords.material.uniforms.fray.value = 0;
    canopy.group.visible = true;
    this.live = canopy;
    this.tilt.set(0, 0);
    this.tiltSpeed.set((Math.random() - .5) * 1.6, 1.5);
  }

  release(state) {
    const canopy = this.live, { worldView, velocity } = state;
    this.live = null;
    canopy.landed = state.mode === 'ground';
    canopy.gone = 0;
    canopy.let = { lat: worldView.lat, lon: worldView.lon, altitude: worldView.altitude, heading: worldView.bodyHeading };
    canopy.from = canopy.group.userData.root.clone();
    canopy.moved = new THREE.Vector3();
    canopy.speed = velocity.clone().clampLength(0, 40);
    canopy.held = canopy.hang.clone();
    canopy.ends = [...canopy.shoulders, ...canopy.hands].map(spot => spot.clone());
    canopy.fillLeft = canopy.fill;
    canopy.nextLook = 0;
    const course = worldView.bodyHeading + .62 * (this.tilt.x < 0 ? -1 : 1);
    canopy.away = new THREE.Vector3(Math.sin(course), 0, -Math.cos(course));
    canopy.under = canopy.landed ? 0 : NaN;
  }

  drift(canopy, dt, state) {
    const { worldView } = state, life = canopy.landed ? LIFE.landed : LIFE.cut;
    canopy.gone += dt;
    canopy.time += dt;
    if (canopy.gone > life) { canopy.group.visible = false; return; }
    const { gone, moved, speed } = canopy;
    const calm = 1 - Math.exp(-dt * 1.6);
    if (canopy.landed) {
      // It topples over ahead of him and to one side, and the air goes out of it.
      canopy.slump = ease(.1, 2.3, gone);
      canopy.settled = ease(.7, 2.6, gone);
      speed.multiplyScalar(1 - calm);
      const { away } = canopy;
      this.lean.setFromAxisAngle(this.air.set(away.z, 0, -away.x), 1.5 * ease(.05, 1.9, gone));
      canopy.hang.copy(canopy.held).premultiply(this.lean);
      moved.addScaledVector(away, dt * 1.1 * (ease(0, .6, gone) - ease(1.4, 2.4, gone)));
    } else {
      // Without his weight it folds up, tumbles and sinks away.
      canopy.fill = canopy.fillLeft * lerp(1, .42, ease(0, 1.1, gone));
      speed.x += (1.5 - speed.x) * calm;
      speed.y += (-4 - speed.y) * (1 - Math.exp(-dt * 2.6));
      speed.z += (.8 - speed.z) * calm;
      this.lean.setFromEuler(this.euler.set(1.1 * Math.sin(gone * .9) * ease(0, 2, gone), .5 * gone * ease(0, 1.5, gone), .5 * Math.sin(gone * 1.4)));
      canopy.hang.copy(canopy.held).multiply(this.lean);
    }
    moved.addScaledVector(speed, dt);

    const { let: spot } = canopy, scale = METERS_PER_DEGREE * Math.max(.05, Math.cos(worldView.lat * Math.PI / 180));
    let east = spot.lon - worldView.lon;
    if (east > 180) east -= 360; else if (east < -180) east += 360;
    const x = east * scale + moved.x, y = spot.altitude - worldView.altitude + moved.y, z = -(spot.lat - worldView.lat) * METERS_PER_DEGREE + moved.z;
    if (Math.hypot(x, y, z) > 900) { canopy.group.visible = false; return; }
    // What lies under it: a roof, a yard. It is asked now and then, where the cloth comes down.
    canopy.nextLook -= dt;
    if (canopy.nextLook <= 0 && state.sampleFloor) {
      canopy.nextLook = .7;
      const reach = canopy.landed ? 5 : 0, south = moved.z + reach * canopy.away.z, side = moved.x + reach * canopy.away.x;
      const floor = state.sampleFloor(spot.lat - south / METERS_PER_DEGREE, spot.lon + side / scale, spot.altitude + moved.y + 3);
      if (Number.isFinite(floor)) canopy.under = floor - spot.altitude;
    }
    canopy.floor = Number.isFinite(canopy.under) ? spot.altitude + canopy.under - worldView.altitude : -1000;
    const { root } = canopy.group.userData;
    root.copy(canopy.from);
    root.x += x; root.y += y; root.z += z;
    if (canopy.floor > -500) root.y = Math.max(canopy.landed ? lerp(root.y, canopy.floor + .08, ease(.1, .9, gone)) : root.y, canopy.floor + .05);
    canopy.ends.forEach((end, i) => {
      const goal = i < 2 ? canopy.shoulders[i] : canopy.hands[i - 2];
      // The loose ends hang from the straps.
      goal.set((i % 2 ? .25 : -.25), canopy.landed ? .1 : -.25, .1).applyQuaternion(canopy.hang).add(root);
    });
    const fray = ease(life - 2.2, life, gone);
    canopy.dye.fray.value = fray;
    canopy.cords.material.uniforms.fray.value = ease(0, .5, fray);
    canopy.build();
  }

  mount(scene, footLevel, bodyHeading) {
    if (this.root.parent !== scene) scene.add(this.root);
    this.root.position.set(0, footLevel, 0);
    this.root.rotation.set(0, bodyHeading, 0);
  }

  renderFirstPerson(renderer, aspect, worldView) {
    this.mount(this.scene, 0, 0);
    const { camera } = this;
    camera.aspect = aspect;
    camera.fov = clamp(worldView.fov || 45, 10, 120);
    camera.updateProjectionMatrix();
    camera.position.fromArray(worldView.position);
    camera.up.fromArray(worldView.up);
    camera.lookAt(this.target.fromArray(worldView.direction).add(camera.position));
    renderer.render(this.scene, camera);
  }

  dispose() {
    this.root.removeFromParent();
    for (const canopy of this.canopies) canopy.dispose();
  }
}

