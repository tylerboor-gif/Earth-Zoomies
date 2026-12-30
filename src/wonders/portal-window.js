import * as THREE from 'three'

// What shimmers around each window.
const ENERGIES = {
  babylon: [[.28, .92, .86], [1, .78, .32]], rhodes: [[.22, .78, 1], [1, .82, .34]], giza: [[1, .80, .28], [.24, .84, .92]],
  pharos: [[1, .56, .24], [.50, .44, 1]], olympia: [[1, .80, .38], [.55, .75, 1]], mausoleum: [[.62, .76, 1], [1, .70, .36]],
  artemis: [[1, .72, .82], [.68, .90, .60]],
}

/** A window onto a wonder: a picture taken inside it, which slides a little against the ring as the player moves past. */
export function createPortalWindow(style, sharedTime, aspect) {
  const [warm, cool] = ENERGIES[style]
  const uniforms = {
    uTime: sharedTime,
    uOpacity: { value: 1 },
    uPicture: { value: null },
    uShown: { value: 0 },
    uAspect: { value: aspect },
    uWarm: { value: new THREE.Vector3(...warm) },
    uCool: { value: new THREE.Vector3(...cool) },
  }
  const picture = globalThis.document && new THREE.TextureLoader().load(`${import.meta.env?.BASE_URL ?? './'}world/portals/${style}.webp`,
    () => { uniforms.uShown.value = 1 }, undefined, () => console.warn(`The picture in the portal to ${style} could not load.`))
  if (picture) uniforms.uPicture.value = picture

  const material = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vToEye;
      void main() {
        vUv = uv;
        vec4 seen = modelViewMatrix * vec4(position, 1.0);
        // From this spot to the eye, in the axes of the window.
        vToEye = -seen.xyz * mat3(modelViewMatrix);
        gl_Position = projectionMatrix * seen;
      }
    `,
    fragmentShader: `
      uniform float uTime, uOpacity, uShown, uAspect;
      uniform vec3 uWarm, uCool;
      uniform sampler2D uPicture;
      varying vec2 vUv;
      varying vec3 vToEye;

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
        vec3 energy = mix(uWarm, uCool, 0.5 + 0.5 * sin(angle * 4.0 + uTime * 1.1));

        // The picture lies behind the ring, and is not mirrored for someone who comes from the back.
        float side = vToEye.z < 0.0 ? -1.0 : 1.0;
        vec2 slide = clamp(vToEye.xy / max(abs(vToEye.z), 1.0), -1.0, 1.0) * -0.10;
        vec2 look = (p + slide) * vec2(side, 1.35 / uAspect) * 0.92; // the pictures are 1.35 times as wide as high
        look += 0.006 * vec2(sin(p.y * 14.0 + uTime * 1.7), cos(p.x * 12.0 + uTime * 1.4)) * smoothstep(0.35, 0.95, r);
        vec3 picture = texture2D(uPicture, clamp(look * 0.5 + 0.5, 0.004, 0.996)).rgb;

        float mainRim = band(w, 0.94, 0.025);
        float outerGlow = band(w, 0.99, 0.098);
        float sparks = pow(max(0.0, cos(angle * 20.0 - uTime * 1.5)), 16.0) * band(r, 1.03, 0.030);

        vec3 shine = energy * (mainRim * 1.5 + outerGlow * 0.6) + vec3(1.0, 0.96, 0.80) * sparks * 1.25;
        float alpha = clamp(inside * 0.97 + mainRim * 0.96 + outerGlow * 0.48 + sparks * 0.72, 0.0, 1.0) * uOpacity;
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(energy * (1.0 - inside * uShown) + shine, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        // The picture got its film look inside the wonder already.
        gl_FragColor.rgb = mix(gl_FragColor.rgb, picture + gl_FragColor.rgb * outerGlow * 0.5, inside * uShown);
      }
    `,
  })
  material.addEventListener('dispose', () => picture?.dispose())
  return material
}
