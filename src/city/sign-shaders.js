// Shop signs and awnings: wall kind 7. The flag says what the face is, and the family byte
// picks the colour of the letters or of the second stripe.
export const signShared = `
uniform sampler2D u_signs;

vec3 signInk(int family) {
  return family == 0 ? vec3(.93, .92, .88) : family == 1 ? vec3(.10, .10, .11) : family == 2 ? vec3(.88, .82, .66)
    : family == 3 ? vec3(.80, .62, .28) : family == 4 ? vec3(.70, .12, .10) : family == 5 ? vec3(.09, .27, .18)
    : family == 6 ? vec3(.10, .17, .36) : vec3(.94, .76, .20);
}

vec3 signFace(vec3 base, vec2 uv, vec2 cell, int flag, int family) {
  if (flag == 1) {
    // Positions are in pixels. The cell says where its name starts, in which row, and how long it is.
    vec2 low = vec2(mod(cell.x, 4096.0), floor(cell.x / 4096.0) * 28.0), high = low + vec2(cell.y, 28.0);
    vec2 dx = dFdx(uv), dy = dFdy(uv);
    float across = max(length(vec2(dx.x, dy.x)), length(vec2(dx.y, dy.y)));
    vec2 sheet = vec2(textureSize(u_signs, 0)), at = clamp(uv, low + .5, high - .5);
    float ink = textureGrad(u_signs, at / sheet, dx / sheet, dy / sheet).r * step(max(abs(at.x - uv.x), abs(at.y - uv.y)), .01);
    // Soft edges sharpen as the letters grow on the screen, and stay soft when they shrink.
    float edge = .28 * min(across, 1.0) + .02;
    return mix(base, signInk(family), mix(smoothstep(.5 - edge, .5 + edge, ink), ink, smoothstep(.8, 1.8, across)));
  }
  if (flag == 2) {
    // Striped canvas, one stripe to each unit.
    float wide = max(fwidth(uv.x), .001), at = abs(fract(uv.x * .5) - .5) * 2.0 - .5;
    float stripe = mix(clamp(at / wide + .5, 0.0, 1.0), .5, smoothstep(.6, 1.5, wide));
    base = mix(base, signInk(family), stripe);
  }
  return base * (.94 + .06 * sin(uv.x * 9.0 + sin(uv.y * 4.0)) * (1.0 - smoothstep(.02, .2, length(fwidth(uv)))));
}
`
