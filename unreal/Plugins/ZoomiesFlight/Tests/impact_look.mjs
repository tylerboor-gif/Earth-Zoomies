// Draws a landing without Unreal, with the very code of the materials, turned from HLSL into GLSL.
//   sh Tests/run.sh <folder> && node Tests/impact_look.mjs <folder>      Needs Playwright.
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const folder = process.argv[2];
const text = readFileSync(new URL('../Content/Python/zoomiesflight_setup.py', import.meta.url), 'utf8');
const part = name => text.match(new RegExp(`^${name} = """\\n([\\s\\S]*?)"""`, 'm'))[1];
const glsl = code => code.replace(/\bF\./g, '').replace(/\bfloat([234])\b/g, 'vec$1').replace(/\blerp\b/g, 'mix').replace(/\bfrac\b/g, 'fract').replace(/\bddx\b/g, 'dFdx').replace(/\bddy\b/g, 'dFdy').replace(/\batan2\b/g, 'atan').replace(/p \+ 41\.7f/g, 'p + vec2(41.7f)').replace(/g \+ 0\.1f/g, 'g + vec2(0.1f)');
const head = `#version 300 es
precision highp float; precision highp int;
#define saturate(x) clamp(x, 0.0, 1.0)
uniform mat4 view; uniform float Size, Reach, Seed, Fade, Soil; uniform vec3 eye, Tint;
const vec3 sun = normalize(vec3(-0.35, 0.65, 0.55));
`;
const vertex = `${head}layout(location=0) in vec3 at; layout(location=1) in vec2 a; layout(location=2) in vec2 b; layout(location=3) in vec2 c; layout(location=4) in vec2 d; layout(location=5) in vec3 n;
out vec2 Spot, More, Rest, Last; out vec3 seen, faces; void main() { Spot = a; More = b; Rest = c; Last = d; faces = n; seen = at; gl_Position = view * vec4(at, 1.0); }`;
const pixel = (code, ground, soft) => `${head}in vec2 Spot, More, Rest, Last; in vec3 seen, faces; out vec4 color;
#define Where (seen.xy / Size * 0.5 + 0.5)
float Opacity, Roughness, Specular; vec3 Normal; ${glsl(part('LACE') + part('CRACK'))}
vec3 paint() { ${glsl(code)} }
void main() { vec3 base = paint(); vec3 n = normalize(faces); vec3 side = normalize(abs(n.z) > 0.9 ? vec3(1.0, 0.0, 0.0) : cross(vec3(0.0, 0.0, 1.0), n));
  n = normalize(side * Normal.x + cross(n, side) * Normal.y + n * Normal.z); if (dot(faces, eye - seen) < 0.0) discard;
  ${ground ? `if (max(abs(Where.x - 0.5), abs(Where.y - 0.5)) > 0.5) Opacity = 0.0;
  float g = Noise(seen.xy * 40.0) * 0.5 + Noise(seen.xy * 110.0) * 0.3 + Noise(seen.xy * 0.6) * 0.2; vec3 tar = mix(vec3(0.075), vec3(0.17), g); if (length(Tint) > 0.01) tar = Tint * mix(0.75, 1.25, g); else if (seen.x > 3.4 || Soil > 0.5) tar = mix(vec3(0.035, 0.075, 0.018), vec3(0.09, 0.16, 0.045), g);
  base = mix(tar, base, Opacity); n = normalize(mix(vec3(0.0, 0.0, 1.0), n, Opacity)); Opacity = 1.0;` : ''}
  vec3 lit = base * ((${soft ? '0.62' : 'max(dot(n, sun), 0.0)'}) * vec3(2.6, 2.45, 2.2) + vec3(0.42, 0.5, 0.62));
  color = vec4(pow(lit / (lit * 0.35 + 1.0), vec3(0.4545)), Opacity); }`;
const programs = { ground: [vertex, pixel(part('GROUND'), true)], stones: [vertex, pixel(part('STONE'))], dust: [vertex, pixel(part('DUST'), false, true)], body: [vertex, pixel('Opacity = 1.0; Roughness = 1.0; Normal = vec3(0.0, 0.0, 1.0); return vec3(0.06, 0.08, 0.2);')] };
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
await page.setContent('<body style="margin:0"><canvas width=960 height=540></canvas>');
for (const file of readdirSync(folder).filter(name => name.startsWith('impact-') && name.endsWith('.json'))) {
  const scene = JSON.parse(readFileSync(`${folder}/${file}`, 'utf8'));
  const url = await page.evaluate(({ scene, programs }) => {
    const canvas = document.querySelector('canvas'), gl = canvas.getContext('webgl2', { preserveDrawingBuffer: true, antialias: true, alpha: false });
    const sub = (a, b) => a.map((v, i) => v - b[i]), dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0), cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const unit = a => a.map(v => v / Math.hypot(...a));
    const eye = scene.eye, z = unit(sub(eye, [0, 0, 0.7])), x = unit(cross([0, 0, 1], z)), y = cross(z, x), f = 1 / Math.tan(0.5), near = 0.1, far = 400;
    const s = [-f * 540 / 960, f], rows = [x.map(v => v * s[0]), y.map(v => v * s[1]), z.map(v => v * (far + near) / (near - far)), z.map(v => -v)];
    const w = [-dot(x, eye) * s[0], -dot(y, eye) * s[1], -dot(z, eye) * (far + near) / (near - far) + 2 * far * near / (near - far), dot(z, eye)];
    const view = new Float32Array(16); for (let c = 0; c < 3; c++) for (let r = 0; r < 4; r++) view[c * 4 + r] = rows[r][c]; w.forEach((v, r) => { view[12 + r] = v; });
    const errors = [];
    const program = ([a, b]) => { const p = gl.createProgram(); for (const [kind, code] of [[gl.VERTEX_SHADER, a], [gl.FRAGMENT_SHADER, b]]) { const one = gl.createShader(kind); gl.shaderSource(one, code); gl.compileShader(one); if (!gl.getShaderParameter(one, gl.COMPILE_STATUS)) errors.push(gl.getShaderInfoLog(one)); gl.attachShader(p, one); } gl.linkProgram(p); return p; };
    gl.depthMask(true); gl.clearColor(0.68, 0.79, 0.9, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.enable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.depthMask(true); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    const draw = (name, sheet) => {
      const p = program(programs[name]); if (errors.length) return; gl.useProgram(p);
      gl.uniformMatrix4fv(gl.getUniformLocation(p, 'view'), false, view); gl.uniform3fv(gl.getUniformLocation(p, 'eye'), eye); gl.uniform3fv(gl.getUniformLocation(p, 'Tint'), scene.Tint);
      for (const one of ['Size', 'Reach', 'Seed', 'Fade', 'Soil']) gl.uniform1f(gl.getUniformLocation(p, one), scene[one]);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(sheet.corners), gl.STATIC_DRAW);
      [3, 2, 2, 2, 2, 3].reduce((o, n, i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, 56, o * 4); return o + n; }, 0);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(sheet.triangles), gl.STATIC_DRAW);
      gl.drawElements(gl.TRIANGLES, sheet.triangles.length, gl.UNSIGNED_INT, 0);
    };
    draw('ground', { corners: [[-200, -200], [200, -200], [200, 200], [-200, 200]].flatMap(q => [...q, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1]), triangles: [0, 1, 2, 0, 2, 3] });
    const body = { corners: [], triangles: [] }; // a kneeling block where he is
    const box = (at, size) => { for (let k = 0; k < 3; k++) for (const sign of [-1, 1]) { const u = (k + 1) % 3, v = (k + 2) % 3, o = body.corners.length / 14, n = [0, 0, 0]; n[k] = sign; for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const c = [0, 0, 0]; c[k] = at[k] + sign * size[k]; c[u] = at[u] + a * size[u]; c[v] = at[v] + b * size[v]; body.corners.push(...c, 0, 0, 0, 0, 0, 0, 0, 0, ...n); } body.triangles.push(o, o + 1, o + 2, o, o + 2, o + 3); } };
    box([-0.05, 0, 0.62], [0.17, 0.24, 0.33]); box([0.12, 0, 1.06], [0.11, 0.09, 0.13]); box([-0.2, 0.15, 0.16], [0.35, 0.08, 0.16]); box([0.2, -0.15, 0.25], [0.2, 0.08, 0.25]); box([0.35, 0.28, 0.35], [0.05, 0.05, 0.35]);
    draw('body', body); draw('stones', scene.stones);
    gl.enable(gl.BLEND); gl.depthMask(false); draw('dust', scene.dust);
    return errors.length ? { errors } : canvas.toDataURL();
  }, { scene, programs });
  if (url.errors) { console.log(url.errors.join('\n')); process.exit(1); }
  writeFileSync(`${folder}/${file.replace('json', 'png')}`, Buffer.from(url.split(',')[1], 'base64'));
}
await browser.close();
