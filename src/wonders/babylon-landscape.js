import * as THREE from 'three';

const SUN = new THREE.Vector3(-.79, .30, -.54).normalize();
const HAZE = new THREE.Color('#cfaa87');
const TAU = Math.PI * 2;

function seededRandom(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function riverCenter(z) {
  return -226 + 17 * Math.sin(z * .012 + .21) + 38 * Math.sin(z * .0034 - .33);
}

function riverWidth(z) {
  return 51 + 12 * Math.sin(z * .0067 + .60) + 7 * Math.cos(z * .018);
}

function skyDome() {
  const geometry = new THREE.SphereGeometry(12, 36, 22);
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: { sun: { value: SUN }, haze: { value: HAZE }, clock: { value: 0 } },
    vertexShader: `
      varying vec3 ray;
      void main() {
        ray = position;
        vec4 clip = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position = vec4(clip.xy, clip.w * 0.999999, clip.w);
      }
    `,
    fragmentShader: `
      uniform vec3 sun, haze;
      uniform float clock;
      varying vec3 ray;

      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float grain(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        vec2 s = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1,0)), s.x), mix(hash(i + vec2(0,1)), hash(i + 1.0), s.x), s.y);
      }
      void main() {
        vec3 r = normalize(ray);
        float y = max(r.y, 0.0);
        float towardSun = clamp(dot(r, sun), 0.0, 1.0);
        vec3 sky = mix(haze, vec3(0.265, 0.427, 0.567), smoothstep(0.02, 0.54, y));
        sky = mix(sky, vec3(0.113, 0.228, 0.355), smoothstep(0.34, 1.0, y));
        sky += vec3(0.44, 0.16, 0.047) * pow(towardSun, 8.0) * (1.0 - 0.70 * y);
        sky += vec3(0.55, 0.26, 0.081) * pow(towardSun, 44.0);
        sky += vec3(1.05, 0.54, 0.16) * pow(towardSun, 280.0);
        float disk = smoothstep(0.99986, 0.99993, towardSun);
        sky += vec3(4.3, 3.15, 1.67) * disk;
        vec2 cloud = r.xz / max(r.y + 0.16, 0.02);
        cloud = vec2(cloud.x + cloud.y * 0.50, cloud.y) * vec2(0.63, 4.75);
        cloud.x += clock * 0.0012;
        float wisps = grain(cloud) * 0.68 + grain(cloud * 2.16 + 7.0) * 0.22 + grain(cloud * 4.1) * 0.10;
        float highCloud = smoothstep(0.54, 0.73, wisps) * smoothstep(0.035, 0.18, y) * (1.0 - smoothstep(0.42, 0.85, y));
        vec3 litCloud = mix(vec3(0.60, 0.49, 0.44), vec3(1.0, 0.54, 0.31), pow(towardSun, 2.0));
        sky = mix(sky, litCloud, highCloud * 0.50);
        gl_FragColor = vec4(sky, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -100;
  return mesh;
}

function groundHeight(x, z) {
  const fromRiver = Math.abs(x - riverCenter(z));
  const riverEdge = riverWidth(z) * .52;
  const bed = (1 - THREE.MathUtils.smoothstep(fromRiver, riverEdge - 8, riverEdge + 7)) * -.92;
  const distant = THREE.MathUtils.smoothstep(Math.max(Math.abs(x) - 240, Math.abs(z) - 220), 60, 460);
  const hills = distant * (2.8 + 4.0 * Math.sin(x * .009 + z * .006) ** 2 + 14.4 * Math.sin(z * .004 - x * .005) ** 4);
  const floodplain = THREE.MathUtils.smoothstep(fromRiver, riverEdge + 45, riverEdge + 130);
  return bed + hills * floodplain;
}

function terrainGeometry() {
  const axis = (inner, outer, fine, coarse) => {
    const points = [];
    for (let a = -outer; a < -inner; a += coarse) points.push(a);
    for (let a = -inner; a < inner; a += fine) points.push(a);
    for (let a = inner; a <= outer; a += coarse) points.push(a);
    return points;
  };
  const xSamples = axis(345, 1515, 4.4, 30);
  const zSamples = axis(410, 1550, 6.2, 30);
  const positions = [];
  const indices = [];
  for (const [row, z] of zSamples.entries()) {
    for (const [col, x] of xSamples.entries()) {
      positions.push(x, groundHeight(x, z), z);
      if (!row || !col) continue;
      const d = row * xSamples.length + col;
      const a = d - xSamples.length - 1;
      indices.push(a, d - 1, d - xSamples.length, d - 1, d, d - xSamples.length);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function groundMaterial() {
  const material = new THREE.MeshStandardMaterial({ roughness: 1 });
  material.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 earth;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nearth = position;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `
      #include <common>
      varying vec3 earth;

      float sandHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float sandNoise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        vec2 s = f * f * (3.0 - 2.0 * f);
        return mix(mix(sandHash(i), sandHash(i + vec2(1,0)), s.x), mix(sandHash(i + vec2(0,1)), sandHash(i + 1.0), s.x), s.y);
      }
      float sandMeander(float z) { return -226.0 + 17.0 * sin(z * 0.012 + 0.21) + 38.0 * sin(z * 0.0034 - 0.33); }
    `).replace('#include <color_fragment>', `
      #include <color_fragment>
      vec2 p = earth.xz;
      float range = distance(cameraPosition, earth);
      float nearDetail = 1.0 - smoothstep(48.0, 185.0, range);
      float fine = sandNoise(p * 0.77 + 8.9);
      float cloud = sandNoise(p * 0.015) * .74 + sandNoise(p * 0.059) * .26;
      vec3 sand = mix(vec3(0.243, 0.138, 0.065), vec3(0.389, 0.267, 0.144), cloud);
      sand *= 0.96 + fine * 0.13;
      sand *= 1.0 + (sandHash(floor(p * 23.0)) - 0.42) * nearDetail * 0.085;
      float river = abs(p.x - sandMeander(p.y));
      float shore = smoothstep(24.0, 42.0, river) * (1.0 - smoothstep(63.0, 100.0, river));
      sand = mix(sand, vec3(0.145, 0.152, 0.073), shore * smoothstep(0.26, 0.78, cloud) * 0.62);
      float main = (1.0 - smoothstep(12.1, 12.7, abs(p.x) + fine * 0.25)) * smoothstep(51.0, 55.0, p.y) * (1.0 - smoothstep(186.0, 207.0, p.y));
      float crosswalk = (1.0 - smoothstep(3.50, 5.8, abs(p.y - 106.0 + sin(p.x * .024) * 1.8)))
         * smoothstep(18.0, 25.0, abs(p.x)) * (1.0 - smoothstep(150.0, 184.0, abs(p.x)));
      float faintTracks = (1.0 - smoothstep(2.4, 3.1, abs(p.x - 89.0 - 7.0 * sin(p.y * .035)))) * .46;
      sand = mix(sand, mix(vec3(0.277,0.174,0.082), vec3(0.398,0.258,0.130), fine), max(crosswalk, faintTracks) * .72);
      float border = smoothstep(9.0, 9.3, abs(p.x));
      vec2 block = p / vec2(2.62, 2.16);
      block.x += mod(floor(block.y), 2.0) * 0.50;
      vec2 seam = min(fract(block), 1.0 - fract(block));
      float mortar = 1.0 - smoothstep(0.016, 0.046 + max(fwidth(block.x), fwidth(block.y)) * 0.36, min(seam.x,seam.y));
      float tint = sandHash(floor(block));
      vec3 slab = mix(vec3(0.334,0.193,0.095), vec3(0.473,0.313,0.172), tint * 0.82 + fine * 0.18);
      slab = mix(slab, vec3(0.256,0.154,0.082) * (0.90 + tint * 0.18), border * 0.70);
      slab *= 1.0 - mortar * (0.13 + nearDetail * 0.21);
      diffuseColor.rgb *= mix(sand, slab, main * .98);
    `);
  };
  return material;
}

function riverMesh() {
  const positions = [];
  const uv = [];
  const faces = [];
  const spans = 382;
  for (let i = 0; i <= spans; i++) {
    const z = -1390 + i * 7.4;
    const center = riverCenter(z);
    const half = riverWidth(z) * .64;
    positions.push(center - half, -.17, z, center + half, -.17, z);
    uv.push(0, z, 1, z);
    if (i) {
      const a = (i - 1) * 2;
      faces.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(faces);
  const material = new THREE.ShaderMaterial({
    uniforms: { clock: { value: 0 }, sun: { value: SUN }, haze: { value: HAZE } },
    vertexShader: `varying vec3 water; varying float across;
      void main() { water = position; across = uv.x; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `
      uniform float clock;
      uniform vec3 sun, haze;
      varying vec3 water;
      varying float across;
      void main() {
        vec2 p = water.xz;
        float ripple = sin(p.x * 1.48 + p.y * .54 + clock * 1.47) * .023 + sin(p.x * .31 - p.y * .44 - clock * .71) * .036;
        float parallel = sin(p.x * .78 + p.y * 1.84 - clock * 1.89) * .021 + sin(p.y * .81 + p.x * .14 + clock * .24) * .049;
        vec3 normal = normalize(vec3(ripple, 1.0, parallel));
        vec3 view = normalize(cameraPosition - water);
        vec3 reflection = reflect(-view, normal);
        float fresnel = .063 + .87 * pow(1.0 - max(0.0, dot(view, normal)), 3.15);
        float glint = pow(max(dot(reflection, sun), 0.0), 81.0);
        vec3 sky = mix(haze, vec3(.25,.38,.50), clamp(reflection.y, 0.0, 1.0));
        vec3 base = mix(vec3(.077, .133, .137), vec3(.120, .194, .186), .5 + parallel * 5.0);
        vec3 color = mix(base, sky, fresnel) + glint * vec3(.63, .32, .108);
        float coast = abs(across - .5) * 2.0;
        color = mix(color, vec3(.171,.150,.094), smoothstep(.65, .9, coast) * .59);
        float distanceFromSky = length(cameraPosition - water) * .00195;
        color = mix(color, haze, 1.0 - exp(-distanceFromSky * distanceFromSky));
        gl_FragColor = vec4(color, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  return new THREE.Mesh(geometry, material);
}

function adobeMaterial() {
  const material = new THREE.MeshStandardMaterial({ roughness: .99 });
  material.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 masonry;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
          masonry = (instanceMatrix * vec4(position, 1.0)).xyz;
        #else
          masonry = position;
        #endif
      `);
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 masonry;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 n = abs(normalize(cross(dFdx(masonry), dFdy(masonry))));
        vec2 stone = vec2(n.x > n.z ? masonry.z : masonry.x, masonry.y) / vec2(.63, .27);
        stone.x += mod(floor(stone.y), 2.0) * .5;
        vec2 edge = min(fract(stone), 1.0 - fract(stone));
        float mortar = smoothstep(0.026, .077, min(edge.x,edge.y));
        float wear = fract(sin(dot(floor(stone), vec2(41.8, 27.2))) * 16611.32);
        float fade = 1.0 - smoothstep(.04, .44, max(fwidth(stone.x), fwidth(stone.y)));
        diffuseColor.rgb *= mix(1.0, (0.92 + wear * .13) * (0.84 + mortar * 0.16), fade * (1.0 - n.y));
      `);
  };
  return material;
}

function instances(name, geometry, material, rows, castsShadow = false) {
  const mesh = new THREE.InstancedMesh(geometry, material, rows.length);
  const transform = new THREE.Object3D();
  const color = new THREE.Color();
  for (const [index, row] of rows.entries()) {
    const [x, y, z, width, height, depth, shade, yaw = 0, roll = 0] = row;
    transform.position.set(x, y, z);
    transform.scale.set(width, height, depth);
    transform.rotation.set(0, yaw, roll);
    transform.updateMatrix();
    mesh.setMatrixAt(index, transform.matrix);
    if (shade) mesh.setColorAt(index, color.set(shade));
  }
  mesh.name = name;
  mesh.castShadow = castsShadow;
  mesh.receiveShadow = true;
  mesh.computeBoundingSphere();
  return mesh;
}

function distantCity(group, low) {
  const random = seededRandom(30476);
  const mud = ['#9c6541', '#af774c', '#bd865b', '#926246', '#a87558', '#c18d61'];
  const bricks = [];
  const glazed = [];
  const plaster = ['#bb905e', '#c69b71', '#b98764', '#ac7953'];
  const pick = rows => rows[Math.floor(random() * rows.length)];
  const block = (x, y, z, w, h, d, color = pick(mud), yaw = 0) => bricks.push([x, y + h / 2, z, w, h, d, color, yaw]);

  // Raked buttresses and recessed courses behind the terrace skyline.
  const wallZ = -244;
  for (const [from, to] of [[-183, 115], [147, 350]]) {
    block((from + to) / 2, 0, wallZ, to - from, 8.1, 5.8, '#a77756');
    block((from + to) / 2, 7.18, wallZ + .45, to - from, .62, 6.2, '#c18c60');
    for (let x = from + 4; x < to; x += 11.2) {
      block(x, 0, wallZ + 2.0, 3.15, 8.5, 4.7, pick(mud));
      block(x, 8.55, wallZ + .8, 3.05, 1.0, 4.1, '#b08257');
      block(x + 5, 8.01, wallZ + .9, 2.1, 1.22, 3.1, '#a47552');
    }
  }

  const gateX = 131;
  const gateZ = wallZ + 1.0;
  const blue = ['#3b636a', '#3e797c', '#324f63', '#507b79'];
  for (const side of [-1, 1]) {
    const x = gateX + side * 10.55;
    block(x, 0, gateZ, 10.8, 4.1, 10.3, '#a67349');
    glazed.push([x, 8.42, gateZ, 10.4, 12.15, 10.0, '#355964']);
    for (const y of [5.7, 10.9, 14.25]) {
      glazed.push([x, y, gateZ + 5.13, 10.52, .42, .54, '#d29a57']);
    }
    for (const inset of [-3.44, 0, 3.44]) {
      glazed.push([x + inset, 8.63, gateZ + 4.82, .53, 10.65, 1.1, pick(blue)]);
      glazed.push([x + inset, 15.45, gateZ + .8, 1.76, 1.82, 8.24, '#426d71']);
      glazed.push([x + inset, 16.51, gateZ + .8, 1.32, .59, 7.72, '#6b8981']);
    }
  }
  const archBase = 6.0;
  const archRadius = 5.14;
  for (let index = 0; index <= 15; index++) {
    const a = index / 15 * Math.PI;
    glazed.push([gateX + Math.cos(a) * archRadius, archBase + Math.sin(a) * archRadius, gateZ, 1.38, 1.23, 8.6, pick(blue), 0, a]);
    glazed.push([gateX + Math.cos(a) * (archRadius + .94), archBase + Math.sin(a) * (archRadius + .94), gateZ + 4.4, .67, 1.48, .36, '#a38460', 0, a]);
  }
  // The open arch can be read against the shaded passage behind it.
  glazed.push([gateX, 12.7, gateZ, 12.25, 2.1, 9.1, '#3e626c']);
  for (const x of [-5.46, 5.46]) glazed.push([gateX + x, 2.95, gateZ, 1.37, 5.9, 8.6, '#3e6571']);

  const count = low ? 70 : 135;
  for (let index = 0; index < count; index++) {
    const x = -154 + random() * 590;
    const z = -281 - random() * 242;
    if (Math.abs(x - gateX) < 13 && z > -314) continue;
    if (Math.abs(x - riverCenter(z)) < 49) continue;
    const w = 4.6 + random() * 14.4;
    const d = 6.4 + random() * 16.8;
    const h = 3.9 + random() * 13.9;
    const y = groundHeight(x, z);
    const yaw = (random() - .5) * .21;
    block(x, y, z, w, h, d, pick(plaster), yaw);
    if (index % 3) {
      block(x - w * .09, y + h - .12, z, w * .72, .82 + random(), d * .78, pick(mud), yaw);
      if (index % 5 === 0) block(x + w * .27, y + h - .4, z + d * .29, 1.47, 4.1, 1.49, pick(mud), yaw);
    }
  }

  for (let tier = 0; tier <= 5; tier++) {
    const x = -105;
    const z = -429;
    block(x - tier * .52, 1.2 + tier * 5.35, z - tier * 1.3, 58 - tier * 9.1, 5.7, 54 - tier * 8.4, pick(plaster));
  }
  const bridgeZ = -286;
  const bridgeX = riverCenter(bridgeZ);
  const bridgeWidth = riverWidth(bridgeZ) + 23;
  block(bridgeX, 2.05, bridgeZ, bridgeWidth, 1.15, 6.7, '#b68a64');
  for (const side of [-1, 1]) {
    block(bridgeX, 3.05, bridgeZ + side * 3.1, bridgeWidth, .64, .58, '#a57a56');
    block(bridgeX + side * bridgeWidth * .51, .35, bridgeZ, 7.3, 2.93, 7.15, '#9c7658');
  }
  for (let x = bridgeX - bridgeWidth * .40; x < bridgeX + bridgeWidth * .48; x += 8.2) block(x, -.88, bridgeZ, 2.1, 3.22, 5.68, '#986e4e');

  const cubes = new THREE.BoxGeometry(1, 1, 1);
  const material = adobeMaterial();
  group.add(instances('Distant mud-brick city', cubes, material, bricks), instances('Glazed northern gate', cubes, material, glazed));
}

function trunkGeometry(height, bend) {
  const positions = [], colors = [], indices = [];
  const sides = 9;
  const layers = 34;
  const bright = new THREE.Color('#a17a52');
  const dark = new THREE.Color('#654a35');
  for (let layer = 0; layer <= layers; layer++) {
    const t = layer / layers;
    const phase = (layer % 3) / 3;
    const radius = (.42 - t * .22 + (phase === 0 ? .042 : 0)) * (1 + .19 * Math.exp(-t * 24));
    for (let side = 0; side < sides; side++) {
      const a = side / sides * TAU + phase * .07;
      positions.push(Math.cos(a) * radius + t * t * bend, t * height, Math.sin(a) * radius - t * t * .19);
      const shade = dark.clone().lerp(bright, .52 + Math.sin(a * 2.7 + layer) * .16 + phase * .35);
      colors.push(shade.r, shade.g, shade.b);
      if (layer > 0) {
        const b = layer * sides + side;
        const d = layer * sides + (side + 1) % sides;
        indices.push(b - sides, b, d - sides, d - sides, b, d);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function palmCrown(height, bend, seed, low) {
  const random = seededRandom(seed);
  const positions = [], colors = [];
  const shades = ['#56643a', '#6f7941', '#576939', '#7e8148', '#44572f', '#526b3c'].map(color => new THREE.Color(color));
  const straw = new THREE.Color('#9e8753');
  const vertex = (point, color, scale = 1) => {
    positions.push(...point);
    colors.push(color.r * scale, color.g * scale, color.b * scale);
  };
  const fronds = low ? 10 : 13;
  for (let index = 0; index < fronds; index++) {
    const angle = index * 2.39996 + random() * .26;
    const dx = Math.cos(angle), dz = Math.sin(angle);
    const leafShade = shades[index % shades.length];
    const upright = index / fronds;
    const length = 3.45 + random() * 1.42 + upright * .08;
    const droop = 1.70 - upright * 2.42 + random() * .27;
    const rise = .42 + upright * .91;
    const point = t => [bend + dx * length * t, height + Math.sin(Math.PI * t * .93) * rise - t ** 1.7 * droop, -.19 + dz * length * t];
    const blades = low ? 8 : 13;
    for (let blade = 0; blade < blades; blade++) {
      const t = .14 + blade / blades * .85;
      const current = point(t);
      const next = point(t + .085);
      const midrib = .067 * (1 - t) + .018;
      vertex([current[0] - dz * midrib, current[1], current[2] + dx * midrib], straw);
      vertex([current[0] + dz * midrib, current[1], current[2] - dx * midrib], straw, .81);
      vertex(next, straw, .77);
      for (const side of [-1, 1]) {
        const reach = (.35 + Math.sin(t * Math.PI) * 1.18) * (1 - t * .53) * (.83 + random() * .32);
        const forward = .34 + .36 * t;
        const width = (.10 + .04 * random()) * (1 - t * .60);
        const tip = [current[0] + dx * forward - dz * side * reach, current[1] - reach * (.28 + .27 * upright), current[2] + dz * forward + dx * side * reach];
        const mid = [(current[0] + tip[0]) * .5, (current[1] + tip[1]) * .5 + reach * .087, (current[2] + tip[2]) * .5];
        const a = [mid[0] - dx * width, mid[1] - .01, mid[2] - dz * width];
        const b = [mid[0] + dx * width, mid[1] + .023, mid[2] + dz * width];
        vertex(current, leafShade, .65); vertex(a, leafShade, .87); vertex(mid, leafShade, 1.16);
        vertex(a, leafShade, .84); vertex(tip, leafShade, .90); vertex(mid, leafShade, 1.06);
        vertex(mid, leafShade, 1.11); vertex(tip, leafShade, .89); vertex(b, leafShade, .83);
        vertex(current, leafShade, .74); vertex(mid, leafShade, 1.17); vertex(b, leafShade, .84);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return geometry;
}

function vegetation(group, low, wind) {
  const random = seededRandom(76230);
  const trunks = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .98 });
  const fronds = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .88, side: THREE.DoubleSide, emissive: '#242b16', emissiveIntensity: .11 });
  fronds.onBeforeCompile = shader => {
    shader.uniforms.babylonWind = wind;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nuniform float babylonWind;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
          float phase = dot(instanceMatrix[3].xz, vec2(.059,.131));
          float sway = sin(babylonWind * 1.47 + phase + position.x * .38) + .36 * sin(babylonWind * 2.37 + phase * .41);
          float tip = smoothstep(.34, 4.8, length(position.xz));
          transformed.x += sway * tip * .106;
          transformed.y += cos(babylonWind * 1.25 + phase + position.z * .28) * tip * .069;
        #endif
      `);
  };
  const groups = [[], [], []];
  const plant = (x, z, scale) => {
    const y = groundHeight(x, z);
    groups[Math.floor(random() * groups.length)].push([x, Math.max(y, -.18), z, scale * (.90 + random() * .16), scale, scale, null, random() * TAU]);
  };

  for (const side of [-1, 1]) {
    for (const [index, z] of [73, 91, 113, 140, 165, 189].entries()) {
      plant(side * (18.4 + random() * 4.4), z + (random() - .5) * 4.6, .95 + random() * .39);
      if (index % 2 === 0) plant(side * (31 + random() * 10.5), z - 2.5 + random() * 8, .81 + random() * .28);
    }
  }
  for (let i = 0; i < (low ? 31 : 57); i++) {
    const z = -376 + random() * 678;
    const s = i % 7 === 0 ? -1 : 1;
    const edge = riverWidth(z) * .62 + 7 + random() * 31;
    plant(riverCenter(z) + s * edge, z, .67 + random() * .64);
  }
  for (const [x, z, count] of [[99, 41, 10], [-102, 1, 13], [144, 112, 14], [109, -97, 10], [-86, -118, 9], [-11, -177, 7], [191, -303, 15]]) {
    for (let i = 0; i < count * (low ? .62 : 1); i++) {
      plant(x + (random() - .5) * 52, z + (random() - .5) * 48, .61 + random() * .72);
    }
  }
  for (const [index, rows] of groups.entries()) {
    const height = 8.3 + index * 1.2;
    const bend = -.84 + index * 1.10;
    group.add(instances('Date palm trunks', trunkGeometry(height, bend), trunks, rows, true));
    group.add(instances('Date palm fronds', palmCrown(height, bend, 56 + index * 21, low), fronds, rows, true));
  }

  const blades = [];
  for (let i = 0; i < 12; i++) {
    const angle = i * 2.39996;
    const h = .29 + random() * .63;
    const lean = .14 + random() * .34;
    const x = Math.cos(angle), z = Math.sin(angle);
    blades.push(x * .14, 0, z * .14, x * .1 - z * .062, 0, z * .1 + x * .062, x * lean, h, z * lean);
    blades.push(x * .14, 0, z * .14, x * lean, h, z * lean, x * .18 + z * .054, .29, z * .18 - x * .054);
  }
  const reedGeometry = new THREE.BufferGeometry();
  reedGeometry.setAttribute('position', new THREE.Float32BufferAttribute(blades, 3));
  reedGeometry.computeVertexNormals();
  const reedMaterial = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: .98 });
  const rows = [];
  for (let i = 0; i < (low ? 370 : 710); i++) {
    const coastal = i < (low ? 230 : 470);
    const z = coastal ? -520 + random() * 922 : -193 + random() * 388;
    const x = coastal
      ? riverCenter(z) + (i % 5 === 0 ? -1 : 1) * (riverWidth(z) * .49 + 2.8 + random() * 12)
      : -191 + random() * 388;
    if (Math.abs(x) < 67 && z > -55 && z < 57 || Math.abs(x) < 14 && z > 47) continue;
    const scale = coastal ? .74 + random() * 1.09 : .32 + random() * .57;
    const palette = coastal ? ['#626844', '#7e7e49', '#565f3b'] : ['#7a7350', '#a69359', '#68694a'];
    rows.push([x, Math.max(-.17, groundHeight(x, z)), z, scale, scale, scale, palette[i % palette.length], random() * TAU]);
  }
  group.add(instances('Reeds and steppe grasses', reedGeometry, reedMaterial, rows));
}

function airborneDust() {
  const random = seededRandom(42776);
  const positions = [];
  const drift = [];
  for (let i = 0; i < 196; i++) {
    positions.push(-147 + random() * 294, .5 + random() ** 1.43 * 17, -76 + random() * 274);
    drift.push(random());
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('drift', new THREE.Float32BufferAttribute(drift, 1));
  const material = new THREE.ShaderMaterial({
    depthWrite: false,
    transparent: true,
    uniforms: { clock: { value: 0 } },
    vertexShader: `
      attribute float drift;
      uniform float clock;
      varying float light;
      void main() {
        vec3 p = position;
        p.x += sin(clock * (0.16 + drift * .28) + drift * 79.0) * (1.1 + drift * 2.4);
        p.y += sin(clock * (0.22 + drift * .29) + drift * 166.0) * .51;
        p.z += cos(clock * .21 + drift * 91.0) * 2.3;
        vec4 view = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * view;
        gl_PointSize = clamp((40.0 + drift * 36.0) / max(1.0, -view.z), 1.0, 3.0);
        light = (0.11 + drift * .22) * smoothstep(1.8, 9.0, -view.z) * (1.0 - smoothstep(65.0, 151.0, -view.z));
      }
    `,
    fragmentShader: `varying float light;
      void main() {
        float mask = 1.0 - smoothstep(0.03, 0.49, distance(gl_PointCoord, vec2(.5)));
        gl_FragColor = vec4(.80, .68, .46, light * mask);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  return new THREE.Points(geometry, material);
}

export function createBabylonLandscape(scene, { quality = 'balanced' } = {}) {
  const low = quality === 'low' || quality === 0;
  const group = new THREE.Group();
  group.name = 'Babylon landscape';
  scene.add(group);

  const previousBackground = scene.background;
  const previousFog = scene.fog;
  const background = HAZE.clone();
  const fog = new THREE.FogExp2(HAZE, .00195);
  scene.background = background;
  scene.fog = fog;

  const sky = skyDome();
  const ground = new THREE.Mesh(terrainGeometry(), groundMaterial());
  ground.name = 'Alluvial ground and ceremonial approach';
  ground.receiveShadow = true;
  const water = riverMesh();
  water.name = 'Euphrates';
  const dust = low ? null : airborneDust();
  group.add(sky, ground, water);
  if (dust) group.add(dust);
  distantCity(group, low);
  const wind = { value: 0 };
  vegetation(group, low, wind);

  const sun = new THREE.DirectionalLight('#ffd1a0', 2.55);
  sun.position.copy(SUN).multiplyScalar(237);
  sun.target.position.set(0, 0, -12);
  sun.position.add(sun.target.position);
  sun.castShadow = true;
  sun.shadow.mapSize.set(low ? 1024 : 2048, low ? 1024 : 2048);
  sun.shadow.camera.left = sun.shadow.camera.bottom = -158;
  sun.shadow.camera.right = sun.shadow.camera.top = 158;
  sun.shadow.camera.near = 15;
  sun.shadow.camera.far = 420;
  sun.shadow.normalBias = .065;
  sun.shadow.bias = -.00014;
  sun.shadow.radius = 2.6;
  const reflected = new THREE.DirectionalLight('#ffd7b4', .33);
  reflected.position.set(76, 31, 140);
  const fill = new THREE.HemisphereLight('#d5e2e6', '#ba926b', 1.62);
  group.add(sun, sun.target, reflected, fill);

  return {
    update(time, camera) {
      if (camera) sky.position.copy(camera.position);
      const clock = Number.isFinite(time) ? time : 0;
      sky.material.uniforms.clock.value = clock;
      water.material.uniforms.clock.value = clock;
      if (dust) dust.material.uniforms.clock.value = clock;
      wind.value = clock;
    },
    dispose() {
      const resources = new Set();
      group.traverse(node => {
        if (node.geometry) resources.add(node.geometry);
        if (node.material) resources.add(node.material);
        if (node.isInstancedMesh) resources.add(node);
      });
      for (const resource of resources) resource.dispose();
      sun.shadow.dispose();
      if (scene.background === background) scene.background = previousBackground;
      if (scene.fog === fog) scene.fog = previousFog;
      group.removeFromParent();
    },
  };
}
