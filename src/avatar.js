import * as THREE from 'three';

const TAU = Math.PI * 2;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const damp = (value, target, dt, rate = 12) => THREE.MathUtils.damp(value, target, rate, dt);
const asNumber = (value, fallback = 0) => Number.isFinite(value) ? value : fallback;

function batchSuit(root) {
  const buckets = new Map();
  root.traverse(part => {
    if (!part.isMesh) return;
    const key = `${part.geometry.id}:${part.material.id}`;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(part);
  });
  const group = new THREE.Group();
  const batches = Array.from(buckets.values(), parts => {
    const { geometry, material } = parts[0];
    const mesh = new THREE.InstancedMesh(geometry, material, parts.length);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    group.add(mesh);
    return { mesh, parts };
  });
  return {
    group,
    update() {
      root.updateMatrixWorld();
      for (const { mesh, parts } of batches) {
        parts.forEach((part, index) => mesh.setMatrixAt(index, part.matrixWorld));
        mesh.instanceMatrix.needsUpdate = true;
      }
    },
    dispose() {
      for (const { mesh } of batches) mesh.dispose();
    },
  };
}

function makeSuit() {
  const clean = new THREE.Color('#e4e5db');
  const scuffed = new THREE.Color('#7b8176');
  const material = (color, roughness = 0.75, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness, ...extra });
  const materials = {
    shell: material(clean),
    flex: material('#262f33', 0.93),
    dark: material('#10191d', 0.84),
    visor: material('#253f48', 0.19, { metalness: 0.55 }),
    trim: material('#76868a', 0.45, { metalness: 0.45 }),
    light: material('#d5fb42', 0.46, { emissive: '#799713', emissiveIntensity: 0.4 }),
    wear: material('#3d3a33', 0.96, { transparent: true, opacity: 0, depthWrite: false }),
  };
  const round = new THREE.SphereGeometry(1, 20, 12);
  const block = new THREE.BoxGeometry(1, 1, 1);
  const cylinder = new THREE.CylinderGeometry(1, 1, 1, 16);

  function part(parent, position, size, type = 'shell', shape = round, angle = 0) {
    const mesh = new THREE.Mesh(shape, materials[type]);
    mesh.position.set(...position);
    mesh.scale.set(...size);
    mesh.rotation.z = angle;
    parent.add(mesh);
    return mesh;
  }

  function joint(parent, x, y, z = 0) {
    const node = new THREE.Group();
    node.position.set(x, y, z);
    parent.add(node);
    return node;
  }

  function arm(parent, side, x, y, z = 0) {
    const upper = joint(parent, x, y, z);
    const fore = joint(upper, 0, -0.31);
    part(upper, [0, -0.045, 0], [0.137, 0.143, 0.143], 'flex');
    part(upper, [0, -0.139, 0], [0.109, 0.173, 0.111]);
    part(upper, [side * 0.058, -0.054, 0.014], [0.097, 0.108, 0.127]);
    part(upper, [side * 0.124, -0.059, 0.026], [0.017, 0.053, 0.055], 'light');
    part(fore, [0, 0, 0], [0.081, 0.081, 0.092], 'flex');
    part(fore, [0, -0.113, 0.001], [0.09, 0.139, 0.091]);
    part(fore, [0.014 * side, -0.184, 0.024], [0.08, 0.038, 0.081], 'trim');
    part(fore, [0, -0.259, -0.012], [0.069, 0.101, 0.06], 'dark');
    part(fore, [-0.047 * side, -0.253, -0.043], [0.028, 0.064, 0.032], 'flex', round, side * -0.28);
    part(fore, [0, -0.278, 0.036], [0.044, 0.044, 0.021], 'trim');
    return { upper, fore };
  }

  function leg(parent, side) {
    const thigh = joint(parent, side * 0.138, -0.065);
    const calf = joint(thigh, 0, -0.409);
    part(thigh, [0, -0.144, 0], [0.137, 0.22, 0.131], 'flex');
    part(thigh, [0, -0.154, -0.041], [0.133, 0.208, 0.129]);
    part(thigh, [side * 0.111, -0.154, 0], [0.028, 0.132, 0.065], 'trim');
    part(thigh, [side * 0.127, -0.149, 0.012], [0.013, 0.1, 0.032], 'light');
    part(calf, [0, 0, 0], [0.103, 0.103, 0.097], 'dark');
    part(calf, [0, 0, -0.058], [0.108, 0.088, 0.067]);
    part(calf, [0, -0.181, 0.002], [0.109, 0.195, 0.101], 'flex');
    part(calf, [0, -0.167, 0.034], [0.101, 0.152, 0.087]);
    part(calf, [0, -0.347, -0.045], [0.117, 0.114, 0.166], 'dark');
    part(calf, [0, -0.4, -0.047], [0.113, 0.038, 0.16], 'trim');
    return { thigh, calf };
  }

  const body = new THREE.Group();
  const torso = joint(body, 0, 0, 0);
  part(torso, [0, 0, 0], [0.258, 0.16, 0.149], 'flex');
  part(torso, [0, 0.149, 0], [0.267, 0.223, 0.155], 'flex');
  part(torso, [0, 0.308, -0.017], [0.338, 0.24, 0.187]);
  part(torso, [0, 0.267, -0.176], [0.199, 0.105, 0.051], 'flex');
  part(torso, [0, 0.298, -0.22], [0.093, 0.017, 0.009], 'light', block);
  part(torso, [0, 0.073, 0], [0.252, 0.049, 0.159], 'dark', cylinder);
  part(torso, [0, 0.078, 0.161], [0.124, 0.052, 0.024], 'trim', block);
  part(torso, [0, 0.08, 0.177], [0.052, 0.017, 0.009], 'light', block);
  part(torso, [0, 0.289, 0.151], [0.222, 0.231, 0.095], 'dark');
  part(torso, [0, 0.291, 0.212], [0.164, 0.181, 0.052], 'trim');
  part(torso, [0, 0.295, 0.25], [0.097, 0.126, 0.024], 'shell');
  part(torso, [0, 0.305, 0.274], [0.024, 0.092, 0.009], 'light', block);
  for (const side of [-1, 1]) {
    part(torso, [side * 0.145, 0.287, 0.232], [0.024, 0.15, 0.012], 'light', block, side * 0.24);
    part(torso, [side * 0.21, 0.171, 0.126], [0.038, 0.062, 0.019], 'wear', round, side * 0.31);
    part(torso, [side * 0.263, 0.415, 0.092], [0.049, 0.13, 0.098], 'shell', round, side * 0.4);
  }

  const head = joint(torso, 0, 0.532);
  part(head, [0, -0.022, 0], [0.115, 0.08, 0.114], 'dark', cylinder);
  part(head, [0, 0.121, 0], [0.171, 0.196, 0.162]);
  part(head, [0, 0.12, -0.092], [0.159, 0.115, 0.096], 'visor');
  part(head, [0, 0.16, -0.175], [0.108, 0.014, 0.014], 'trim');
  part(head, [0, 0.139, 0.156], [0.077, 0.058, 0.019], 'flex');
  part(head, [0, 0.146, 0.176], [0.054, 0.012, 0.01], 'light', block);
  for (const side of [-1, 1]) {
    part(head, [side * 0.155, 0.108, 0.019], [0.024, 0.081, 0.076], 'flex');
    part(head, [side * 0.179, 0.108, 0.019], [0.014, 0.041, 0.04], 'trim');
  }

  const chaseArms = [-1, 1].map(side => arm(torso, side, side * 0.362, 0.392));
  const legs = [-1, 1].map(side => leg(body, side));
  const fpRig = new THREE.Group();
  const fpArms = [-1, 1].map(side => arm(fpRig, side, side * 0.435, -0.51, -1.02));
  const chaseDraw = batchSuit(body);
  const firstPersonDraw = batchSuit(fpRig);

  return {
    body, head, chaseArms, legs, fpRig, fpArms, chaseDraw, firstPersonDraw,
    updateWear(wear) {
      materials.shell.color.copy(clean).lerp(scuffed, wear * 0.75);
      materials.wear.opacity = wear * 0.76;
      materials.light.emissiveIntensity = 0.4 * (1 - wear * 0.63);
    },
    dispose() {
      chaseDraw.dispose();
      firstPersonDraw.dispose();
      for (const item of [...Object.values(materials), round, block, cylinder]) item.dispose();
    },
  };
}

function makeAir() {
  const uniforms = {
    time: { value: 0 },
    aspect: { value: 1 },
    flow: { value: 0 },
    transonic: { value: 0 },
    shock: { value: 0 },
    heightFade: { value: 1 },
    tilt: { value: 0 },
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    vertexShader: `
      varying vec2 screenPos;
      void main() {
        screenPos = position.xy;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }`,
    fragmentShader: `
      uniform float time, aspect, flow, transonic, shock, heightFade, tilt;
      varying vec2 screenPos;

      float hash(float n) { return fract(sin(n * 162.71) * 48376.281); }
      float bell(float d) { return exp(-d * d); }
      void main() {
        vec2 p = screenPos - vec2(tilt * 0.15, -0.09);
        p.x *= aspect;
        float radius = length(p);
        float angle = atan(p.y, p.x);
        float direction = angle * 29.0;
        float rayId = floor(direction);
        float noise = hash(rayId);
        float streak = 1.0 - smoothstep(0.015, 0.085, abs(fract(direction) - 0.5));
        float travel = fract(radius * (0.8 + 0.65 * noise) - time * (0.47 + noise * 0.63) + noise);
        float trail = smoothstep(0.5, 0.91, travel) * (1.0 - smoothstep(0.91, 0.99, travel));
        float wind = streak * trail * smoothstep(0.33, 1.08, radius) * flow * 0.28;
        float wave = 0.0;
        if (shock > 0.001) {
          float ringRadius = 0.18 + pow(1.0 - shock, 0.8) * (0.8 + aspect);
          float displaced = radius + sin(8.0 * angle + time * 1.6) * 0.018;
          float rim = bell((displaced - ringRadius) * 41.0);
          float halo = bell((displaced - ringRadius + 0.036) * 14.0);
          wave = (rim * 0.43 + halo * 0.15) * shock;
        }
        float shockFront = length(vec2(p.x * 0.78, p.y * 1.33)) - 0.67;
        float curve = sin(angle * 5.0 + time * 6.0) * 0.018;
        float cone = bell((shockFront + curve) * 19.0);
        cone *= (0.3 + 0.7 * pow(abs(sin(angle)), 2.7)) * transonic * 0.1;
        float alpha = (wind + wave + cone) * heightFade;
        vec3 hue = mix(vec3(0.50, 0.78, 0.94), vec3(0.93, 0.98, 1.0), clamp(wave * 3.0, 0.0, 1.0));
        gl_FragColor = vec4(hue, alpha);
      }`,
  });
  const geometry = new THREE.PlaneGeometry(2, 2);
  const screen = new THREE.Mesh(geometry, material);
  screen.frustumCulled = false;
  const scene = new THREE.Scene();
  scene.add(screen);
  return { scene, uniforms, dispose: () => { material.dispose(); geometry.dispose(); } };
}

class FlightSound {
  volume = 0.52;
  context = null;

  async unlock() {
    const Audio = globalThis.AudioContext ?? globalThis.webkitAudioContext;
    if (!Audio) return;
    try {
      if (!this.context) {
        this.context = new Audio();
        const audio = this.context;
        const wind = audio.createBuffer(1, audio.sampleRate * 2, audio.sampleRate);
        const samples = wind.getChannelData(0);
        let brown = 0;
        for (let index = 0; index < samples.length; index++) {
          brown = brown * 0.962 + (Math.random() * 2 - 1) * 0.052;
          samples[index] = brown * 1.85 + (Math.random() * 2 - 1) * 0.13;
        }
        this.source = audio.createBufferSource();
        this.source.buffer = wind;
        this.source.loop = true;
        this.windFilter = audio.createBiquadFilter();
        this.windFilter.type = 'lowpass';
        this.windFilter.frequency.value = 320;
        this.windGain = audio.createGain();
        this.windGain.gain.value = 0;
        this.source.connect(this.windFilter).connect(this.windGain).connect(audio.destination);
        this.source.start();
      }
      if (this.context.state === 'suspended') await this.context.resume();
    } catch {
      // The overlays still work with browser audio disabled.
    }
  }

  update(flow, altitudeFactor, muted) {
    if (!this.windGain) return;
    const now = this.context.currentTime;
    this.windFilter.frequency.setTargetAtTime(280 + flow * 2300, now, 0.18);
    this.windGain.gain.setTargetAtTime(muted ? 0 : flow * altitudeFactor * this.volume * 0.28, now, 0.13);
  }

  boom(altitudeFactor) {
    if (this.context?.state !== 'running' || this.volume <= 0) return;
    const audio = this.context;
    const burst = audio.createBuffer(1, Math.round(audio.sampleRate * 0.72), audio.sampleRate);
    const samples = burst.getChannelData(0);
    let rumble = 0;
    for (let index = 0; index < samples.length; index++) {
      const t = index / audio.sampleRate;
      const second = Math.max(0, t - 0.098);
      const envelope = (1 - Math.exp(-t * 190)) * Math.exp(-t * 15);
      const tail = (1 - Math.exp(-second * 185)) * Math.exp(-second * 22) * 0.58;
      rumble = rumble * 0.89 + (Math.random() * 2 - 1) * 0.11;
      samples[index] = clamp((rumble * 1.6 + Math.sin(t * TAU * 54 * Math.exp(-t * 1.6)) * 0.58) * (envelope + tail), -1, 1);
    }
    const source = audio.createBufferSource();
    source.buffer = burst;
    const gain = audio.createGain();
    gain.gain.value = this.volume * altitudeFactor * 0.72;
    source.connect(gain).connect(audio.destination);
    source.onended = () => { source.disconnect(); gain.disconnect(); };
    source.start();
  }

  dispose() {
    this.source?.stop();
    this.context?.close().catch(() => {});
  }
}

export class AvatarEffects {
  constructor(container) {
    this.container = container;
    this.scene = new THREE.Scene();
    this.suit = makeSuit();
    this.air = makeAir();
    this.sound = new FlightSound();
    this.camera = new THREE.PerspectiveCamera(38, 1, 0.045, 40);
    this.effectCamera = new THREE.Camera();
    this.target = new THREE.Vector3();
    this.renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
    this.renderer.autoClear = false;
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.32;
    this.canvas = this.renderer.domElement;
    this.canvas.setAttribute('aria-hidden', 'true');
    Object.assign(this.canvas.style, {
      position: 'absolute', inset: '0', width: '100%', height: '100%',
      pointerEvents: 'none', display: 'none',
    });
    this.container.appendChild(this.canvas);
    this.scene.add(this.suit.chaseDraw.group, this.suit.firstPersonDraw.group);
    this.scene.add(new THREE.HemisphereLight(0xcce6fb, 0x666756, 2.0));
    const sun = new THREE.DirectionalLight(0xfff3dd, 2.5);
    sun.position.set(-3, 5, 4);
    const rim = new THREE.DirectionalLight(0xa3e3ff, 1.5);
    rim.position.set(3, 1, -3);
    this.scene.add(sun, rim);
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(container);
    this.quality = 1.5;
    this.time = 0;
    this.gait = 0;
    this.shock = 0;
    this.supersonic = false;
    this.lastBoom = false;
    this.resize();
  }

  resize() {
    const { clientWidth: width, clientHeight: height } = this.container;
    if (!width || !height) return;
    const ratio = Math.min(this.quality, globalThis.devicePixelRatio || 1);
    if (this.width !== width || this.height !== height || this.pixelRatio !== ratio) {
      this.width = width;
      this.height = height;
      this.pixelRatio = ratio;
      this.renderer.setPixelRatio(ratio);
      this.renderer.setSize(width, height, false);
      this.camera.aspect = width / height;
      this.camera.updateProjectionMatrix();
      this.air.uniforms.aspect.value = this.camera.aspect;
    }
  }

  setQuality(value) {
    this.quality = clamp(asNumber(value, 1.5), 0.65, 2);
    this.resize();
  }

  setVolume(value) {
    this.sound.volume = clamp(asNumber(value, 0.52), 0, 1);
  }

  unlockAudio() {
    return this.sound.unlock();
  }

  update(dt, state = {}) {
    dt = clamp(asNumber(dt), 0, 0.08);
    const mode = state.mode ?? 'idle';
    const visible = state.visible !== false;
    const paused = Boolean(state.paused);
    const firstPerson = Boolean(state.firstPerson);
    const speedEffects = state.speedEffects !== false;
    const speed = Math.max(0, asNumber(state.speed));
    const mach = Math.max(0, asNumber(state.mach));
    const wear = clamp(asNumber(state.wear), 0, 1);
    const bank = clamp(asNumber(state.bank), -1, 1);
    const pitch = clamp(asNumber(state.pitch), -1.6, 1.6);
    const flight = mode === 'flight' || mode === 'flying';
    const drop = mode === 'drop' || mode === 'fall' || mode === 'falling';
    const jump = mode === 'jump' || mode === 'airborne';
    const running = mode === 'run' || Boolean(state.running);
    const moving = !flight && !drop && !jump && (state.moving ?? (speed > 0.45 || mode === 'walk' || running));
    const altitude = asNumber(state.altitude);
    const atmosphere = clamp(Math.exp(-Math.max(0, altitude - 8000) / 24500), 0, 1);
    const audibleAtmosphere = altitude < 36000 ? atmosphere : atmosphere * clamp((45000 - altitude) / 9000, 0, 1);
    const flow = clamp((speed - 12) / 460, 0, 1);
    this.sound.update(flow, audibleAtmosphere, !visible || paused);
    this.canvas.style.display = visible ? 'block' : 'none';
    if (!visible || !this.width) return;

    if (!paused) {
      this.time += dt;
      this.shock = Math.max(0, this.shock - dt * 0.86);
      const boom = Boolean(state.boom);
      const crossedMach = !this.supersonic && mach >= 1;
      if (audibleAtmosphere > 0 && (state.boom === undefined ? crossedMach : boom && !this.lastBoom)) {
        this.shock = 1;
        this.sound.boom(audibleAtmosphere);
      }
      this.lastBoom = boom;
      if (mach >= 1 || mach < 0.97) this.supersonic = mach >= 1;
    }
    this.suit.updateWear(wear);
    const { chaseDraw, firstPersonDraw } = this.suit;
    chaseDraw.group.visible = !firstPerson;
    firstPersonDraw.group.visible = firstPerson;
    const chaseRate = paused ? 0 : dt;
    if (firstPerson) {
      this.camera.position.set(0, 0, 0.2);
      this.target.set(0, 0, -1);
      this.poseFirstPerson(chaseRate, { flight, drop, jump, moving, running, bank });
      firstPersonDraw.update();
    } else {
      this.camera.position.set(0.4, flight ? 0.96 : 1.16, flight ? 5.4 : 6.0);
      this.target.set(0, flight ? 0.48 : 0.64, 0);
      this.poseChase(chaseRate, { flight, drop, jump, moving, running, bank, pitch, speed });
      chaseDraw.update();
    }
    this.camera.lookAt(this.target);

    const uniforms = this.air.uniforms;
    uniforms.time.value += paused ? 0 : dt * (0.55 + flow * 2.85);
    uniforms.flow.value = moving ? 0 : flow;
    uniforms.transonic.value = clamp(1 - Math.abs(mach - 1.12) * 1.9, 0, 1);
    uniforms.shock.value = this.shock;
    uniforms.heightFade.value = atmosphere;
    uniforms.tilt.value = bank;
    this.renderer.clear();
    this.renderer.render(this.scene, this.camera);
    if (speedEffects && (flow > 0.005 || this.shock > 0)) this.renderer.render(this.air.scene, this.effectCamera);
  }

  poseChase(dt, { flight, drop, jump, moving, running, bank, pitch, speed }) {
    const { body, head, chaseArms, legs } = this.suit;
    const cruise = clamp(speed / 230, 0, 1);
    const gaitRate = running ? 2.7 : 1.65;
    this.gait += moving ? dt * TAU * gaitRate : 0;
    const bob = moving ? Math.abs(Math.sin(this.gait)) * (running ? 0.097 : 0.05) : Math.sin(this.time * 2.4) * 0.013;
    const forward = flight ? -1.15 - cruise * 0.35 : drop ? -0.77 : jump ? -0.19 : running && moving ? -0.16 : 0;
    body.position.y = damp(body.position.y, -0.33 + bob - (flight ? 0.09 : 0), dt);
    body.rotation.x = damp(body.rotation.x, forward + (flight || drop ? pitch * 0.14 : 0), dt);
    body.rotation.y = damp(body.rotation.y, flight ? -0.09 : 0, dt);
    body.rotation.z = damp(body.rotation.z, -bank * (flight ? 0.65 : 0.29), dt);
    head.rotation.x = damp(head.rotation.x, flight ? 0.46 : drop ? 0.20 : jump ? 0.09 : -pitch * 0.13, dt);
    head.rotation.y = damp(head.rotation.y, flight ? -bank * 0.24 : 0, dt);
    for (let index = 0; index < 2; index++) {
      const side = index === 0 ? -1 : 1;
      const stride = Math.sin(this.gait + index * Math.PI);
      const arm = chaseArms[index];
      const leg = legs[index];
      let swing = moving ? -stride * (running ? 0.77 : 0.42) : 0.02;
      let elbow = running && moving ? 1.08 : 0.16;
      let spread = 0.085;
      let step = moving ? stride * (running ? 0.88 : 0.56) : 0;
      let knee = moving ? Math.max(0, -stride) * (running ? 0.94 : 0.66) : 0;
      if (flight) {
        swing = index === 0 ? -2.78 : -2.39 + cruise * 2.27;
        elbow = index === 0 ? -0.13 : -0.43;
        spread = 0.10 + (1 - cruise) * 0.41;
        step = side * 0.10;
        knee = 0.12 + index * 0.16 * (1 - cruise);
      } else if (drop) {
        swing = -0.42;
        elbow = 0.68;
        spread = 1.11;
        step = side * 0.09;
        knee = 0.58 + index * 0.19;
      } else if (jump) {
        swing = side * 0.61 - 0.56;
        elbow = 0.84;
        spread = 0.19;
        step = -0.37 + side * 0.45;
        knee = 0.66 + side * 0.24;
      }
      arm.upper.rotation.x = damp(arm.upper.rotation.x, swing, dt);
      arm.upper.rotation.z = damp(arm.upper.rotation.z, side * spread, dt);
      arm.fore.rotation.x = damp(arm.fore.rotation.x, elbow, dt);
      leg.thigh.rotation.x = damp(leg.thigh.rotation.x, step, dt);
      leg.thigh.rotation.z = damp(leg.thigh.rotation.z, side * (drop ? 0.22 : 0.035), dt);
      leg.calf.rotation.x = damp(leg.calf.rotation.x, knee, dt);
    }
  }

  poseFirstPerson(dt, { flight, drop, jump, moving, running, bank }) {
    const { fpRig, fpArms } = this.suit;
    const traversal = flight || drop;
    this.gait += moving ? dt * TAU * (running ? 2.7 : 1.65) : 0;
    fpRig.rotation.z = damp(fpRig.rotation.z, -bank * (traversal ? 0.30 : 0.10), dt);
    for (let index = 0; index < 2; index++) {
      const side = index === 0 ? -1 : 1;
      const arm = fpArms[index];
      const stride = Math.sin(this.gait + index * Math.PI);
      const lift = moving ? stride * (running ? 0.11 : 0.052) : Math.sin(this.time * 2.4 + index) * 0.009;
      const x = side * (drop ? 0.66 : flight ? 0.47 : 0.46);
      const y = (flight ? -0.37 : drop || jump ? -0.42 : running && moving ? -0.46 : -0.50) + lift;
      const z = flight ? -0.90 : -1.02;
      arm.upper.position.x = damp(arm.upper.position.x, x, dt);
      arm.upper.position.y = damp(arm.upper.position.y, y, dt);
      arm.upper.position.z = damp(arm.upper.position.z, z, dt);
      arm.upper.rotation.x = damp(arm.upper.rotation.x, traversal ? 1.59 : 0.78 - lift * 4, dt);
      arm.upper.rotation.z = damp(arm.upper.rotation.z, side * (traversal ? -0.43 : -0.54), dt);
      arm.fore.rotation.x = damp(arm.fore.rotation.x, traversal ? 0.14 : 0.95 + lift * 2, dt);
      arm.fore.rotation.y = damp(arm.fore.rotation.y, side * (flight ? -0.24 : -0.13), dt);
    }
  }

  dispose() {
    this.observer.disconnect();
    this.sound.dispose();
    this.air.dispose();
    this.suit.dispose();
    this.renderer.dispose();
    this.canvas.remove();
  }
}
