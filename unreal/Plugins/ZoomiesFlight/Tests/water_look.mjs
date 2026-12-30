// Draws the water's reaction without Unreal, with the very code of the materials, turned from HLSL into GLSL.
//   sh Tests/run.sh <folder> && node Tests/water_look.mjs <folder>      Needs Playwright.
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const folder = process.argv[2];
const text = readFileSync(new URL('../Content/Python/zoomiesflight_setup.py', import.meta.url), 'utf8');
const part = name => text.match(new RegExp(`^${name} = """\\n([\\s\\S]*?)"""`, 'm'))[1];
const glsl = code => code.replace(/\bF\./g, '').replace(/\bfloat([234])\b/g, 'vec$1').replace(/\blerp\b/g, 'mix').replace(/\bfrac\b/g, 'fract').replace(/\bddx\b/g, 'dFdx').replace(/\bddy\b/g, 'dFdy');
const head = `#version 300 es
precision highp float; precision highp int;
#define saturate(x) clamp(x, 0.0, 1.0)
uniform mat4 view; uniform float Push, Churn, Fast, Clock; uniform vec2 Drift, Along; uniform vec3 eye;
`;
const vertex = (lift, near) => `${head}layout(location=0) in vec3 at; layout(location=1) in vec2 a; layout(location=2) in vec2 b; layout(location=3) in vec2 c;
out vec2 Spot, More, Rest; out vec3 seen; ${lift ? glsl(part('WAVE')) : ''}
void main() { Spot = a; More = b; Rest = c; vec3 p = at; ${lift ? 'p.z += max(0.0, Level(a, Along, Fast, Push, Clock)) + 0.03;' : ''} ${near ? 'p += normalize(eye - p) * 0.08;' : ''} seen = p; gl_Position = view * vec4(p, 1.0); }`;
const pixel = (functions, code) => `${head}in vec2 Spot, More, Rest; in vec3 seen; out vec4 color;
#define Place (seen * 100.0)
float Opacity, Roughness; vec3 Normal; ${glsl(functions)}
vec3 paint() { ${glsl(code)} }
void main() { vec3 base = paint(); vec3 sun = normalize(vec3(-0.3, 0.6, 0.55)), look = normalize(eye - seen);
  float shine = pow(max(dot(Normal, normalize(sun + look)), 0.0), mix(400.0, 4.0, Roughness)) * mix(3.0, 0.02, Roughness);
  float mirror = (0.03 + 0.97 * pow(1.0 - max(dot(Normal, look), 0.0), 5.0)) * (1.0 - Roughness);
  vec3 lit = base * (max(dot(Normal, sun), 0.0) * 0.85 + 0.25) + vec3(0.42, 0.58, 0.78) * mirror + shine;
  color = vec4(pow(lit, vec3(0.4545)), Opacity); }`;
const plain = `${head}in vec2 Spot, More, Rest; in vec3 seen; out vec4 color;
void main() { vec3 n = normalize(vec3(0.03 * sin(seen.x * 2.0 + sin(seen.y)), 0.03 * sin(seen.y * 2.6 + seen.x * 0.7), 1.0)), look = normalize(eye - seen);
  vec3 lit = seen.z < 0.001 && Rest.x < 0.5 ? vec3(0.008, 0.026, 0.040) + vec3(0.42, 0.58, 0.78) * (0.03 + 0.97 * pow(1.0 - max(dot(n, look), 0.0), 5.0)) : vec3(0.10, 0.12, 0.25) * (0.6 + 0.8 * Spot.y);
  color = vec4(pow(lit, vec3(0.4545)), 1.0); }`;
const programs = { patch: [vertex(true, true), pixel(part('LACE') + part('WAVE'), part('PATCH'))], wake: [vertex(false, true), pixel(part('LACE'), part('WAKE'))], rings: [vertex(false, true), pixel(part('LACE'), part('RING'))], spray: [vertex(false), pixel(part('LACE'), part('SPRAY'))], plain: [vertex(false), plain] };
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
await page.setContent('<body style="margin:0"><canvas width=960 height=540></canvas>');
for (const file of readdirSync(folder).filter(name => name.endsWith('.json'))) {
  const scene = JSON.parse(readFileSync(`${folder}/${file}`, 'utf8'));
  const url = await page.evaluate(({ scene, programs }) => {
    const canvas = document.querySelector('canvas'), gl = canvas.getContext('webgl2', { preserveDrawingBuffer: true, antialias: true });
    const sub = (a, b) => a.map((v, i) => v - b[i]), dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0), cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const unit = a => a.map(v => v / Math.hypot(...a));
    const eye = scene.eye, z = unit(sub(eye, [2, 0, 0.6 + Math.max(0, scene.boots * 0.7)])), x = unit(cross([0, 0, 1], z)), y = cross(z, x), f = 1 / Math.tan(0.65), near = 0.1, far = 4000;
    // Unreal's axes are left-handed, so x runs the other way on the screen.
    const s = [-f * 540 / 960, f], rows = [x.map(v => v * s[0]), y.map(v => v * s[1]), z.map(v => v * (far + near) / (near - far)), z.map(v => -v)];
    const w = [-dot(x, eye) * s[0], -dot(y, eye) * s[1], -dot(z, eye) * (far + near) / (near - far) + 2 * far * near / (near - far), dot(z, eye)];
    const view = new Float32Array(16); for (let c = 0; c < 3; c++) for (let r = 0; r < 4; r++) view[c * 4 + r] = rows[r][c]; w.forEach((v, r) => { view[12 + r] = v; });
    const errors = [];
    const program = ([a, b]) => { const p = gl.createProgram(); for (const [kind, code] of [[gl.VERTEX_SHADER, a], [gl.FRAGMENT_SHADER, b]]) { const one = gl.createShader(kind); gl.shaderSource(one, code); gl.compileShader(one); if (!gl.getShaderParameter(one, gl.COMPILE_STATUS)) errors.push(gl.getShaderInfoLog(one)); gl.attachShader(p, one); } gl.linkProgram(p); return p; };
    gl.clearColor(0.68, 0.79, 0.9, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.enable(gl.DEPTH_TEST); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    const draw = (name, sheet) => {
      const p = program(programs[name]); if (errors.length) return; gl.useProgram(p);
      gl.uniformMatrix4fv(gl.getUniformLocation(p, 'view'), false, view); gl.uniform3fv(gl.getUniformLocation(p, 'eye'), eye);
      for (const one of ['Push', 'Churn', 'Fast', 'Clock']) gl.uniform1f(gl.getUniformLocation(p, one), scene[one]);
      for (const one of ['Drift', 'Along']) gl.uniform2fv(gl.getUniformLocation(p, one), scene[one]);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(sheet.corners), gl.STATIC_DRAW);
      [3, 2, 2, 2].reduce((o, n, i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, 36, o * 4); return o + n; }, 0);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(sheet.triangles), gl.STATIC_DRAW);
      gl.drawElements(gl.TRIANGLES, sheet.triangles.length, gl.UNSIGNED_INT, 0);
    };
    const body = { corners: [], triangles: [] };
    const quad = points => { const o = body.corners.length / 9; points.forEach((q, i) => body.corners.push(...q, 0, i / 3, 0, 0, 1, 0)); body.triangles.push(o, o + 1, o + 2, o, o + 2, o + 3); };
    draw('plain', { corners: [[-3000, -3000], [3000, -3000], [3000, 3000], [-3000, 3000]].flatMap(q => [...q, 0, 0, 0, 0, 0, 0, 0]), triangles: [0, 1, 2, 0, 2, 3] });
    const [l, h] = scene.flat ? [0.9, 0.2] : [0.25, 0.92], m = scene.boots + 0.92; // a box where he is
    for (const side of [-0.25, 0.25]) quad([[-l, side, m - h], [l, side, m - h], [l, side, m + h], [-l, side, m + h]]);
    for (const end of [-l, l]) quad([[end, -0.25, m - h], [end, 0.25, m - h], [end, 0.25, m + h], [end, -0.25, m + h]]);
    quad([[-l, -0.25, m + h], [l, -0.25, m + h], [l, 0.25, m + h], [-l, 0.25, m + h]]); draw('plain', body);
    gl.enable(gl.BLEND); gl.depthMask(false); for (const name of ['wake', 'patch', 'rings', 'spray']) draw(name, scene[name]);
    gl.depthMask(true); gl.disable(gl.BLEND);
    return errors.length ? { errors } : canvas.toDataURL();
  }, { scene, programs });
  if (url.errors) { console.log(url.errors.join('\n')); process.exit(1); }
  writeFileSync(`${folder}/${file.replace('json', 'png')}`, Buffer.from(url.split(',')[1], 'base64'));
}
await browser.close();
