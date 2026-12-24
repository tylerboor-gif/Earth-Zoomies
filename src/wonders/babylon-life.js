import * as THREE from 'three'

// River traffic and birds over Babylon.
const HAZE = new THREE.Color().setRGB(.78, .72, .64)
const TAU = Math.PI * 2;

function seededRandom(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

/** Course of the Euphrates past the gardens. */
export function riverCenter(z) {
  return -226 + 17 * Math.sin(z * 0.012 + 0.21) + 38 * Math.sin(z * 0.0034 - 0.33);
}

export function riverCenterSlope(z) {
  return 17 * 0.012 * Math.cos(z * 0.012 + 0.21) + 38 * 0.0034 * Math.cos(z * 0.0034 - 0.33);
}

export function riverWidth(z) {
  return 54 + 12 * Math.sin(z * 0.0067 + 0.60) + 7 * Math.cos(z * 0.018);
}

export function createRiverBoats(group, low, mats) {
  const segZ = 20, segU = 12;
  const hullPos = [], hullUv = [], hullIdx = [];
  const beamAt = t => Math.sin(Math.pow(t, 0.90) * Math.PI) * 1.48;
  const sheerAt = t => Math.pow(Math.abs(t - 0.5) * 2, 2.3) * 1.65;
  for (let iz = 0; iz <= segZ; iz++) {
    const t = iz / segZ;
    const z = THREE.MathUtils.lerp(-5.8, 5.8, t);
    const beam = beamAt(t);
    const sheer = sheerAt(t);
    for (let iu = 0; iu <= segU; iu++) {
      const u = (iu / segU) * 2 - 1;
      const ang = u * Math.PI * 0.5;
      const strake = 1 + Math.sin(Math.abs(u) * Math.PI * 5) * 0.02;
      const x = Math.sin(ang) * beam * strake;
      const y = -0.22 + (1 - Math.cos(ang)) * 0.96 + sheer;
      hullPos.push(x, y, z);
      hullUv.push(t * 3.5, (iu / segU) * 2.0);
      if (iz > 0 && iu > 0) {
        const d = iz * (segU + 1) + iu;
        const a = d - (segU + 1) - 1;
        hullIdx.push(a, d - (segU + 1), d - 1, d - 1, d - (segU + 1), d);
      }
    }
  }
  const hullGeo = new THREE.BufferGeometry();
  hullGeo.setAttribute('position', new THREE.Float32BufferAttribute(hullPos, 3));
  hullGeo.setAttribute('uv', new THREE.Float32BufferAttribute(hullUv, 2));
  hullGeo.setIndex(hullIdx);
  hullGeo.computeVertexNormals();

  // Recessed interior planked cedar deck
  const deckPos = [], deckUv = [], deckIdx = [];
  for (let iz = 0; iz <= segZ; iz++) {
    const t = iz / segZ;
    const z = THREE.MathUtils.lerp(-5.3, 5.3, t);
    const beam = beamAt(t) * 0.90;
    const y = 0.58 + sheerAt(t) * 0.88;
    for (let ix = 0; ix <= 4; ix++) {
      const u = (ix / 4) * 2 - 1;
      deckPos.push(u * beam, y + (1 - u * u) * 0.05, z);
      deckUv.push(u * 2.0, t * 6.0);
      if (iz > 0 && ix > 0) {
        const d = iz * 5 + ix;
        const a = d - 6;
        deckIdx.push(a, d - 5, d - 1, d - 1, d - 5, d);
      }
    }
  }
  const deckGeo = new THREE.BufferGeometry();
  deckGeo.setAttribute('position', new THREE.Float32BufferAttribute(deckPos, 3));
  deckGeo.setAttribute('uv', new THREE.Float32BufferAttribute(deckUv, 2));
  deckGeo.setIndex(deckIdx);
  deckGeo.computeVertexNormals();

  // Raised gunwale rails & curved Mesopotamian prow/stern stemposts
  const makeGunwale = side => {
    const pts = [];
    for (let i = 0; i <= 14; i++) {
      const t = i / 14;
      pts.push(new THREE.Vector3(side * beamAt(t) * 0.98, 0.76 + sheerAt(t), THREE.MathUtils.lerp(-5.7, 5.7, t)));
    }
    return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 18, 0.075, 6, false);
  };
  const gunwaleLGeo = makeGunwale(-1);
  const gunwaleRGeo = makeGunwale(1);

  const makeStem = dir => new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 2.15, dir * 5.65),
    new THREE.Vector3(0, 2.85, dir * 6.25),
    new THREE.Vector3(0, 3.32, dir * 5.95),
    new THREE.Vector3(0, 3.15, dir * 5.55),
  ]), 12, 0.10, 7, false);
  const prowStemGeo = makeStem(1);
  const sternStemGeo = makeStem(-1);

  // Woven arched reed shade canopy over the aft cargo bay
  const canopyArch = new THREE.Shape();
  canopyArch.moveTo(-1.05, 0);
  canopyArch.quadraticCurveTo(-1.12, 1.38, 0, 1.52);
  canopyArch.quadraticCurveTo(1.12, 1.38, 1.05, 0);
  canopyArch.lineTo(0.93, 0);
  canopyArch.quadraticCurveTo(0.98, 1.24, 0, 1.38);
  canopyArch.quadraticCurveTo(-0.98, 1.24, -0.93, 0);
  canopyArch.closePath();
  const canopyGeo = new THREE.ExtrudeGeometry(canopyArch, { depth: 2.35, bevelEnabled: false, curveSegments: 10 });
  canopyGeo.translate(0, 0, -1.175);

  const thwartGeo = new THREE.BoxGeometry(1, 0.10, 0.28);
  const oarGeo = new THREE.CylinderGeometry(0.045, 0.055, 4.1, 6);
  const bladeGeo = new THREE.BoxGeometry(0.32, 1.15, 0.04);
  const jarGeo = new THREE.LatheGeometry([
    new THREE.Vector2(0.01, 0), new THREE.Vector2(0.11, 0.10), new THREE.Vector2(0.22, 0.42),
    new THREE.Vector2(0.19, 0.66), new THREE.Vector2(0.08, 0.82), new THREE.Vector2(0.10, 0.90),
  ], 8);

  // Curved triangular billowing lateen felucca sail + diagonal spar & mast
  const sailShape = new THREE.Shape();
  sailShape.moveTo(0, 0);
  sailShape.lineTo(0, 6.4);
  sailShape.quadraticCurveTo(2.7, 3.8, 4.8, 0.45);
  sailShape.closePath();
  const sailGeo = new THREE.ShapeGeometry(sailShape, 10);
  const sPos = sailGeo.getAttribute('position');
  for (let i = 0; i < sPos.count; i++) {
    const x = sPos.getX(i), y = sPos.getY(i);
    sPos.setZ(i, Math.sin((x / 4.8) * Math.PI) * Math.sin((y / 6.4) * Math.PI) * 0.78);
  }
  sailGeo.computeVertexNormals();

  const mastGeo = new THREE.CylinderGeometry(0.065, 0.11, 7.2, 7);
  const yardGeo = new THREE.CylinderGeometry(0.045, 0.055, 7.6, 6);
  const stayGeo = new THREE.CylinderGeometry(0.018, 0.018, 1, 5);

  const hullMat = new THREE.MeshStandardMaterial({
    color: '#6e492a',
    normalMap: mats?.barkPbr ? mats.barkPbr.normalMap : null,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughness: 0.88,
  });
  const deckMat = new THREE.MeshStandardMaterial({ color: '#9c7548', roughness: 0.90 });
  const trimMat = new THREE.MeshStandardMaterial({ color: '#d4a14c', metalness: 0.45, roughness: 0.42 });
  const reedMat = new THREE.MeshStandardMaterial({ color: '#c4a468', roughness: 0.94, side: THREE.DoubleSide });
  const ropeMat = new THREE.MeshStandardMaterial({ color: '#baa075', roughness: 0.95 });
  const jarMat = new THREE.MeshStandardMaterial({ color: '#b5613b', roughness: 0.82 });
  const sailMat = new THREE.MeshStandardMaterial({
    color: '#f5ead4',
    roughness: 0.84,
    side: THREE.DoubleSide,
  });
  const saffronSailMat = new THREE.MeshStandardMaterial({
    color: '#e5a446',
    roughness: 0.82,
    side: THREE.DoubleSide,
  });
  const lapisSailMat = new THREE.MeshStandardMaterial({
    color: '#2d688a',
    roughness: 0.82,
    side: THREE.DoubleSide,
  });

  const makeStay = (a, b) => {
    const dir = b.clone().sub(a);
    const mesh = new THREE.Mesh(stayGeo, ropeMat);
    mesh.scale.set(1, dir.length(), 1);
    mesh.position.copy(a).add(b).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    return mesh;
  };

  // Translucent foaming V-wake plane behind each river felucca
  const wakeGeo = new THREE.PlaneGeometry(5.6, 12.5, 1, 1);
  wakeGeo.rotateX(-Math.PI / 2);
  const wakeClock = { value: 0 };
  const wakeMat = new THREE.ShaderMaterial({
    uniforms: { uClock: wakeClock },
    transparent: true,
    depthWrite: false,
    vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `
      uniform float uClock;
      varying vec2 vUv;
      void main() {
        float along = 1.0 - vUv.y;
        float spread = mix(0.12, 0.46, along);
        float dx = abs(vUv.x - 0.5);
        float edge = exp(-pow((dx - spread) * 15.0, 2.0));
        float ripple = 0.55 + 0.45 * sin(along * 24.0 - uClock * 4.8 + dx * 10.0);
        float fade = smoothstep(0.0, 0.14, along) * (1.0 - smoothstep(0.30, 1.0, along));
        float alpha = clamp(edge * 0.54 * ripple * fade, 0.0, 0.46);
        if (alpha < 0.015) discard;
        gl_FragColor = vec4(0.92, 0.96, 0.94, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });

  const boats = [];
  const count = low ? 4 : 8;
  const rand = seededRandom(5192);
  const sailPalette = [sailMat, saffronSailMat, lapisSailMat];
  for (let i = 0; i < count; i++) {
    const boat = new THREE.Group();
    const hull = new THREE.Mesh(hullGeo, hullMat);
    hull.castShadow = !low;
    hull.receiveShadow = true;
    const deck = new THREE.Mesh(deckGeo, deckMat);
    deck.receiveShadow = true;
    const gunL = new THREE.Mesh(gunwaleLGeo, trimMat);
    const gunR = new THREE.Mesh(gunwaleRGeo, trimMat);
    const prow = new THREE.Mesh(prowStemGeo, hullMat);
    const stern = new THREE.Mesh(sternStemGeo, hullMat);
    boat.add(hull, deck, gunL, gunR, prow, stern);

    for (const tz of [-3.0, 0.2, 2.4]) {
      const tn = (tz + 5.8) / 11.6;
      const th = new THREE.Mesh(thwartGeo, hullMat);
      th.scale.set(Math.max(0.7, beamAt(tn) * 1.75), 1, 1);
      th.position.set(0, 0.68 + sheerAt(tn) * 0.88, tz);
      boat.add(th);
    }

    // Woven arched reed canopy over stern quarter
    const canopy = new THREE.Mesh(canopyGeo, reedMat);
    canopy.position.set(0, 0.72, -1.75);
    canopy.castShadow = !low;
    boat.add(canopy);

    // Terracotta Euphrates trade amphorae near bow waist
    for (const [jx, jz] of [[-0.45, 2.1], [0.38, 2.35]]) {
      const jar = new THREE.Mesh(jarGeo, jarMat);
      jar.position.set(jx, 0.74, jz);
      boat.add(jar);
    }

    // Steering oar angled off starboard stern quarter
    const oar = new THREE.Group();
    oar.position.set(0.82, 1.38, -4.1);
    oar.rotation.set(0.78, -0.12, 0.18);
    const shaft = new THREE.Mesh(oarGeo, hullMat);
    shaft.position.y = -1.2;
    const blade = new THREE.Mesh(bladeGeo, trimMat);
    blade.position.y = -2.85;
    oar.add(shaft, blade);
    boat.add(oar);

    // Tapered mast, lateen yardarm, billowing sail & taut hemp stays
    const mast = new THREE.Mesh(mastGeo, hullMat);
    mast.position.set(0, 4.05, 0.55);
    mast.castShadow = !low;
    const yawSign = i % 2 ? 1 : -1;
    const sailPivot = new THREE.Group();
    sailPivot.position.set(0, 1.15, 0.55);
    sailPivot.rotation.y = Math.PI / 2 + yawSign * 0.18;
    const sail = new THREE.Mesh(sailGeo, sailPalette[i % sailPalette.length]);
    sail.castShadow = !low;
    const yard = new THREE.Mesh(yardGeo, hullMat);
    yard.position.set(2.25, 3.45, 0.08);
    yard.rotation.z = 0.66;
    sailPivot.add(sail, yard);
    boat.add(mast, sailPivot);

    const mastTop = new THREE.Vector3(0, 7.45, 0.55);
    boat.add(
      makeStay(mastTop, new THREE.Vector3(0, 2.35, 5.75)),
      makeStay(mastTop, new THREE.Vector3(0, 2.25, -5.55)),
      makeStay(mastTop, new THREE.Vector3(-1.42, 0.92, 0.35)),
      makeStay(mastTop, new THREE.Vector3(1.42, 0.92, 0.35)),
    );

    const wake = new THREE.Mesh(wakeGeo, wakeMat);
    wake.position.set(0, 0.05, -11.5);
    wake.userData.skipGtao = true;
    wake.renderOrder = 2;
    boat.add(wake);

    const scale = 0.92 + rand() * 0.38;
    boat.scale.setScalar(scale);
    group.add(boat);
    boats.push({
      mesh: boat,
      baseZ: -540 + (i / count) * 920 + (rand() - 0.5) * 40,
      lane: (rand() - 0.5) * 20,
      speed: (i % 2 === 0 ? 1 : -1) * (2.6 + rand() * 2.0),
      phase: rand() * TAU,
    });
  }

  return {
    update(clock) {
      wakeClock.value = clock;
      const span = 960;
      const minZ = -580;
      for (const b of boats) {
        const raw = b.baseZ + clock * b.speed;
        const z = ((((raw - minZ) % span) + span) % span) + minZ;
        const x = riverCenter(z) + b.lane;
        const slope = riverCenterSlope(z);
        const dir = b.speed >= 0 ? 1 : -1;
        b.mesh.position.set(x, -0.15 + Math.sin(clock * 1.9 + b.phase) * 0.08, z);
        b.mesh.rotation.set(
          Math.sin(clock * 1.4 + b.phase) * 0.026,
          Math.atan2(slope * dir, dir),
          Math.cos(clock * 1.7 + b.phase) * 0.036,
        );
      }
    },
  };
}

export function createSoaringBirds(low) {
  const count = low ? 14 : 28;
  const rand = seededRandom(8831);

  // Swept-wing gull/falcon silhouette (wingspan ~1.9m, body ~0.9m)
  const wingVerts = [
    // Left inner wing
    0, 0, 0.35, -0.45, 0.04, 0.05, 0, 0, -0.35,
    // Left outer wingtip
    -0.45, 0.04, 0.05, -0.95, 0.02, -0.18, 0, 0, -0.35,
    // Right inner wing
    0, 0, 0.35, 0, 0, -0.35, 0.45, 0.04, 0.05,
    // Right outer wingtip
    0.45, 0.04, 0.05, 0, 0, -0.35, 0.95, 0.02, -0.18,
  ];
  const instGeo = new THREE.InstancedBufferGeometry();
  instGeo.setAttribute('position', new THREE.Float32BufferAttribute(wingVerts, 3));
  const centers = new Float32Array(count * 3);
  const orbits = new Float32Array(count * 4); // radius, angularSpeed, phase, flapSpeed

  for (let i = 0; i < count; i++) {
    const overRiver = i % 3 === 0;
    centers[i * 3] = overRiver ? -160 + (rand() - 0.5) * 140 : (rand() - 0.5) * 180;
    centers[i * 3 + 1] = 34 + rand() * 54;
    centers[i * 3 + 2] = overRiver ? -60 + (rand() - 0.5) * 260 : -15 + (rand() - 0.5) * 170;

    orbits[i * 4] = 24 + rand() * 52;
    orbits[i * 4 + 1] = (rand() > 0.5 ? 1 : -1) * (0.09 + rand() * 0.11);
    orbits[i * 4 + 2] = rand() * TAU;
    orbits[i * 4 + 3] = 5.2 + rand() * 3.2;
  }
  instGeo.setAttribute('aCenter', new THREE.InstancedBufferAttribute(centers, 3));
  instGeo.setAttribute('aOrbit', new THREE.InstancedBufferAttribute(orbits, 4));
  instGeo.instanceCount = count;

  const material = new THREE.ShaderMaterial({
    uniforms: { clock: { value: 0 }, haze: { value: HAZE } },
    side: THREE.DoubleSide,
    vertexShader: `
      attribute vec3 aCenter;
      attribute vec4 aOrbit;
      uniform float clock;
      varying float vFog;
      varying float vSunLit;
      void main() {
        float rad = aOrbit.x;
        float spd = aOrbit.y;
        float ph = aOrbit.z;
        float flapSpd = aOrbit.w;
        float angle = ph + clock * spd;

        // Wing flap concentrated toward outer wingtips with occasional serene gliding pauses
        float glide = smoothstep(-0.2, 0.5, sin(clock * 0.55 + ph * 3.0));
        float tip = abs(position.x);
        float flap = sin(clock * flapSpd + ph * 7.0) * 0.38 * tip * (0.25 + 0.75 * glide);

        vec3 local = position * 1.15;
        local.y += flap;

        // Bank into the thermal circle and face the tangent heading
        float dir = spd >= 0.0 ? 1.0 : -1.0;
        float bank = -dir * 0.24;
        float cb = cos(bank), sb = sin(bank);
        local.xy = vec2(local.x * cb - local.y * sb, local.x * sb + local.y * cb);

        float heading = angle + dir * 1.5707963;
        float ch = cos(heading), sh = sin(heading);
        vec3 rotated = vec3(local.x * ch + local.z * sh, local.y, -local.x * sh + local.z * ch);

        vec3 worldPos = aCenter + vec3(cos(angle) * rad, sin(angle * 2.0 + ph) * 3.2, sin(angle) * rad) + rotated;
        vec4 mv = modelViewMatrix * vec4(worldPos, 1.0);
        gl_Position = projectionMatrix * mv;
        float d = length(mv.xyz) * .0006;
        vFog = 1.0 - exp(-d * d);
        vSunLit = clamp(0.45 + 0.55 * abs(position.x), 0.0, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 haze;
      varying float vFog;
      varying float vSunLit;
      void main() {
        vec3 wingCol = mix(vec3(0.16, 0.13, 0.11), vec3(0.92, 0.84, 0.70), vSunLit * 0.72);
        vec3 col = mix(wingCol, haze, vFog);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });

  const mesh = new THREE.Mesh(instGeo, material);
  mesh.frustumCulled = false;
  mesh.name = 'Soaring birds';
  mesh.userData.skipGtao = true;
  return mesh;
}
