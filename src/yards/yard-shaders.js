// The colours of the yard map, read in the same way for the ground and for the blades of grass on it.
export const yardShared = `
uniform float u_yardReady;
uniform vec4 u_yardFit;
// Its first layer is what grows, its second what is laid.
uniform highp sampler2DArray u_yardLand;
uniform sampler2D u_yardPaved;

// Where the photograph lies in the shade of a tree it is nearly black, and blue. The trees here throw
// their own shade, so the lawn under them has to be as bright as the rest of it.
vec3 outOfShade(vec3 seen, float below, float risen) {
  float dim = dot(seen, vec3(.3, .59, .11));
  if (dim >= below || risen <= 0.0) return seen;
  vec3 lawn = mix(seen * (.15 / max(dim, .012)), vec3(.150, .172, .082), .7);
  return mix(seen, lawn, (1.0 - smoothstep(below * .2, below, dim)) * .85 * risen);
}

// How surely grass grows here, and not bare earth, sand or gravel. A brown lawn that is alive is still a lawn.
float lushness(vec3 seen, float bare) {
  return (1.0 - bare) * max(smoothstep(-.03, .03, seen.g - seen.r * .95), .42 * (1.0 - smoothstep(.2, .6, bare)));
}

// A lawn is never one green: moss and clover in the damp spots, thin and yellow ones where feet and dogs go.
// broad and fine are three noises each, some metres and some hand widths wide.
vec3 mottled(vec3 lawn, vec3 broad, vec3 fine, float lush) {
  float damp = smoothstep(.52, .70, broad.g * .7 + fine.g * .3), tired = smoothstep(.54, .74, broad.b * .72 + fine.r * .28);
  vec3 seen = mix(lawn, lawn * vec3(.62, .82, .78), damp * .85);
  seen = mix(seen, dot(lawn, vec3(.3, .59, .11)) * vec3(1.62, 1.36, .66), tired * .75 * (1.0 - damp));
  return mix(lawn, seen * (.80 + .40 * fine.b), lush);
}

// What grows, or lies bare. low: 1 near the ground, 0 where the photograph is the truth. touch: 1 close to the eye.
vec3 yardGround(vec3 seen, float lush, float low, float touch) {
  seen = outOfShade(seen, .15, low);
  // Photographs from the sky lean to blue. Low down that turns lawns teal. Dry earth is warm already.
  seen *= mix(vec3(1.0), mix(vec3(1.05, 1.0, .92), vec3(1.00, 1.05, .78), lush), low);
  // A photograph from the sky is exposed for roofs and concrete, and lawns come out nearly black in it.
  seen *= 1.0 + touch * mix(.55, .25, lush) * (1.0 - smoothstep(.10, .34, dot(seen, vec3(.3, .59, .11))));
  // The air between the camera and the ground washed the picture out. Close by there is none.
  seen *= mix(vec3(1.0), mix(vec3(.90, .85, .80), vec3(.76, .93, .56), lush), touch);
  // No field is as yellow as a photograph of ripe grass, and no desert as orange.
  float most = max(seen.r, max(seen.g, max(seen.b, .001))), rich = 1.0 - min(seen.r, min(seen.g, seen.b)) / most;
  float limit = mix(.42, .72, lush);
  return mix(seen, vec3(dot(seen, vec3(.3, .59, .11))), smoothstep(limit, limit + .28, rich) * .45 * touch);
}
`
