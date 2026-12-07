export const cityFragmentShader = `
in vec4 v_color;
in vec2 v_st;
flat in vec3 v_facade;
in vec2 v_geographic;
in vec3 v_eyePosition;

float surfaceNoise(vec2 cell) {
    return fract(52.9829189 * fract(dot(cell, vec2(0.06711056, 0.00583715))));
}

float tileGrain(vec2 uv) {
    vec2 cell = floor(uv);
    vec2 f = fract(uv);
    vec2 blend = f * f * (3.0 - 2.0 * f);
    return mix(mix(surfaceNoise(cell), surfaceNoise(cell + vec2(1.0, 0.0)), blend.x),
        mix(surfaceNoise(cell + vec2(0.0, 1.0)), surfaceNoise(cell + vec2(1.0)), blend.x), blend.y);
}

float distanceToBox(vec2 uv, vec2 radius) {
    vec2 d = abs(uv) - radius;
    return max(d.x, d.y);
}

float covered(float distanceToEdge, float aa) {
    return 1.0 - smoothstep(-aa, aa, distanceToEdge);
}

vec3 masonry(vec3 base, vec2 uv, float style, float seed, float detail) {
    bool siding = style < 1.5 && seed > 0.44;
    bool brick = style < 1.5 || (style < 2.5 && seed < 0.50);
    vec2 repeat = siding ? vec2(5.2, 0.22) : brick ? vec2(0.26, 0.094) : vec2(1.20, 0.52);
    vec2 tile = uv / repeat;
    tile.x += 0.5 * mod(floor(tile.y), 2.0);
    vec2 seam = fract(tile);
    vec2 grainAA = fwidth(tile);
    float materialDetail = detail * (1.0 - smoothstep(0.19, 0.65, max(grainAA.x, grainAA.y)));
    float horizontal = smoothstep(0.025, siding ? 0.22 : 0.11, seam.y);
    float vertical = siding ? 1.0 : smoothstep(0.035, 0.13, seam.x);
    float relief = horizontal * vertical;
    float grain = tileGrain(uv * (brick ? 36.0 : 19.0));
    float tone = surfaceNoise(floor(tile) + seed * 52.0);
    vec3 aggregate = base * (0.86 + tone * 0.18 + grain * 0.13);
    vec3 joint = siding ? base * 0.48 : mix(base, vec3(0.54, 0.51, 0.46), 0.38);
    return mix(base, mix(joint, aggregate, relief), materialDetail);
}

vec2 wallParallax(vec3 eye, vec2 uv, float depth, out float fresnel) {
    // Recover the tangent frame from the existing wall mesh and UVs. Each
    // façade uses four vertices per span, irrespective of its window count.
    vec3 dx = dFdx(eye);
    vec3 dy = dFdy(eye);
    vec2 sx = dFdx(uv);
    vec2 sy = dFdy(uv);
    vec3 viewDirection = normalize(-eye);
    vec3 normal = normalize(cross(dx, dy));
    float facing = abs(dot(normal, viewDirection));
    fresnel = pow(1.0 - facing, 4.0);
    float orientation = sx.x * sy.y - sy.x * sx.y < 0.0 ? -1.0 : 1.0;
    vec3 along = normalize(dx * sy.y - dy * sx.y) * orientation;
    vec3 up = normalize(dy * sx.x - dx * sy.x) * orientation;
    vec2 offset = vec2(dot(viewDirection, along), dot(viewDirection, up)) * depth;
    return clamp(offset / max(facing, 0.23), vec2(-0.55), vec2(0.55));
}

vec3 shadeFacade(vec3 base, vec2 uv, float style, float distance) {
    float seed = fract((v_facade.x + v_facade.y) * 933.0);
    bool house = style < 1.5;
    bool glazing = style > 2.5 && style < 3.5;
    bool industrial = style > 4.5;
    float nearDetail = 1.0 - smoothstep(56.0, 240.0, distance);
    float storey = house ? 2.87 : glazing ? 3.78 : 3.33;
    float bay = house ? 2.75 : glazing ? 1.72 : industrial ? 5.70 : 3.08;
    vec2 grid = uv / vec2(bay, storey) + vec2(seed * 0.62, -0.02);
    vec2 uvPixel = max(fwidth(uv), vec2(0.009));
    float aa = clamp(max(uvPixel.x, uvPixel.y), 0.012, 0.26);
    float detail = 1.0 - smoothstep(0.23, 1.10, max(uvPixel.x, uvPixel.y));
    float floorLevel = floor(grid.y);
    vec2 panel = (fract(grid) - vec2(0.5)) * vec2(bay, storey);
    vec2 opening = house ? vec2(0.58, 0.72) : glazing ? vec2(0.76, 1.53) :
        industrial ? vec2(0.87, 0.52) : vec2(0.86, 1.04);
    bool streetLevel = uv.y < 4.25 && !house && !industrial;
    if (streetLevel) {
        float storefront = uv.x / (glazing ? 3.45 : 3.84) + seed;
        panel = vec2((fract(storefront) - 0.5) * (glazing ? 3.45 : 3.84), uv.y - 1.87);
        opening = vec2(glazing ? 1.47 : 1.40, 1.66);
    }
    float bayShade = surfaceNoise(vec2(floor(grid.x), floorLevel) + seed * 14.0);
    vec3 material = glazing ? mix(base, vec3(0.22, 0.25, 0.27), 0.34) : masonry(base, uv, style, seed, nearDetail);
    if (!glazing) {
        bool siding = house && seed > 0.44;
        bool brick = !siding && (house || (style < 2.5 && seed < 0.68));
        float textureTile = siding ? 0.0 : brick ? 1.0 : 2.0;
        float repeatMeters = siding ? 1.0 : brick ? 4.0 : 1.805;
        vec2 textureUv = uv / repeatMeters + vec2(seed, seed * 0.71);
        material = shadePhotoSurface(material, textureUv, textureTile, distance, 0.92);
    }
    float plinth = 1.0 - smoothstep(0.43, 0.54, uv.y);
    material = mix(material, base * 0.57 + vec3(0.055), plinth * 0.81);
    float stringCourse = covered(abs(fract(grid.y) - 0.07) * storey - 0.055, aa);
    if (!glazing) material = mix(material, base * 1.25, stringCourse * 0.41 * detail);
    float cornice = covered(abs(uv.y - 3.87) - 0.105, aa) * detail;
    if (streetLevel || (!house && floorLevel == 1.0)) {
        material = mix(material, base * 1.24 + vec3(0.045), cornice * 0.82);
    }

    float panelEdge = distanceToBox(panel, opening);
    float surround = covered(panelEdge - (house ? 0.11 : 0.15), aa) * detail;
    float aperture = covered(panelEdge, aa) * detail;
    float sill = covered(distanceToBox(panel - vec2(0.0, -opening.y - 0.035), vec2(opening.x + 0.13, 0.045)), aa) * detail;
    material = mix(material, base * (house ? 1.07 : 1.20) + vec3(0.11), max(surround - aperture, sill) * 0.78);
    float fresnel = 0.15;
    vec2 offset = vec2(0.0);
    if (nearDetail > 0.0) {
        offset = wallParallax(v_eyePosition, uv, glazing ? 0.045 : 0.19, fresnel) * nearDetail;
    }
    if (aperture > 0.001) {
        vec2 pane = panel - offset;
        float innerEdge = distanceToBox(pane, opening - vec2(0.055));
        float paneMask = covered(innerEdge, aa);
        float jamb = 1.0 - paneMask;
        float reflectedBand = smoothstep(0.18, 0.87, fract((uv.x + uv.y * 0.69) * 0.097 + fresnel * 0.73 + seed));
        float horizon = smoothstep(-0.72, 0.94, pane.y + uv.y * 0.012);
        vec3 glass = mix(vec3(0.085, 0.108, 0.122), vec3(0.29, 0.47, 0.61), horizon);
        glass *= 0.63 + bayShade * 0.22 + reflectedBand * 0.25 + fresnel * 0.46;
        glass = mix(glass, vec3(0.52, 0.41, 0.25) * 0.58, step(0.80, bayShade) * (1.0 - fresnel) * 0.58);
        float mullion = covered(abs(pane.x) - (glazing ? 0.035 : 0.025), aa);
        float transom = covered(abs(pane.y - opening.y * 0.43) - 0.027, aa);
        vec3 frame = mix(base * 0.62, vec3(0.48, 0.52, 0.51), glazing ? 0.67 : 0.32);
        glass = mix(glass, frame, max(mullion, transom) * detail);
        vec3 recess = mix(glass, base * (0.23 + 0.24 * fresnel), jamb * 0.96);
        material = mix(material, recess, aperture);
    }
    if (house && uv.y < 2.6) {
        vec2 door = vec2((fract(uv.x / 7.8 + seed) - 0.43) * 7.8, uv.y - 0.93);
        float doorCell = covered(distanceToBox(door, vec2(0.51, 1.08)), aa) * nearDetail;
        float doorFrame = covered(distanceToBox(door, vec2(0.59, 1.15)), aa) * nearDetail;
        vec3 doorColor = mix(base * 0.31, vec3(0.25, 0.30, 0.25), seed);
        float panels = covered(abs(fract(door.y * 1.6) - 0.03) - 0.03, aa);
        material = mix(material, base * 0.69 + vec3(0.16), doorFrame - doorCell);
        material = mix(material, doorColor * (0.94 - panels * 0.17), doorCell);
    }
    return material;
}

vec3 shadeRoad(vec3 base, vec2 uv, float roadHalfWidth, float shoulder, float role, float distance) {
    float lateral = abs(uv.x);
    vec2 pixel = max(fwidth(uv), vec2(0.012));
    float aa = min(pixel.x, 0.12);
    float nearDetail = 1.0 - smoothstep(30.0, 115.0, distance);
    float detail = nearDetail * (1.0 - smoothstep(0.10, 0.60, max(pixel.x, pixel.y)));
    float aggregate = tileGrain(uv * 24.0);
    float wear = tileGrain(uv / vec2(0.70, 6.0));
    vec3 asphalt = base * (0.96 + (aggregate * 0.20 + wear * 0.14 - 0.13) * detail);
    if (role < 2.5 || role > 4.5) {
        asphalt = shadePhotoSurface(asphalt, uv / 3.0, 4.0, distance, 0.89);
    }
    asphalt *= 1.0 - 0.11 * exp(-12.0 * abs(roadHalfWidth - lateral));
    if (role > 2.5 && role < 3.5) {
        float ruts = exp(-2.2 * abs(lateral - roadHalfWidth * 0.63));
        return mix(asphalt, asphalt * vec3(1.17, 1.08, 0.92), ruts * 0.80);
    }
    if (shoulder > 0.0 || role > 3.5 && role < 4.5) {
        vec3 concrete = vec3(0.59, 0.58, 0.53) * (0.91 + aggregate * 0.13 * detail);
        concrete = shadePhotoSurface(concrete, uv / 1.8, 5.0, distance, 0.93);
        float joints = covered(abs(fract(uv.y / 1.45) - 0.5) * 1.45 - 0.018, min(pixel.y, 0.08)) * detail;
        concrete *= 1.0 - 0.32 * joints;
        if (role > 3.5 && role < 4.5) return mix(base, concrete, 0.7);
        float edge = smoothstep(roadHalfWidth - aa, roadHalfWidth + aa, lateral);
        float curb = covered(abs(lateral - roadHalfWidth - 0.075) - 0.075, aa);
        asphalt = mix(mix(asphalt, concrete, edge), concrete * 1.20, curb);
    }
    if (role < 1.5 || role > 4.5) {
        float dash = smoothstep(0.15, 0.23, fract(uv.y / 8.5)) * (1.0 - smoothstep(0.57, 0.63, fract(uv.y / 8.5)));
        float center = covered(abs(lateral - (role < 1.5 ? 0.13 : 0.0)) - 0.062, aa);
        float edgeLine = covered(abs(lateral - roadHalfWidth + 0.35) - 0.05, aa);
        float paint = (0.78 + 0.22 * aggregate * detail) * (1.0 - smoothstep(0.18, 0.48, pixel.x));
        vec3 stripe = role < 1.5 ? vec3(0.76, 0.67, 0.42) : vec3(0.77, 0.79, 0.77);
        asphalt = mix(asphalt, stripe, center * dash * paint);
        asphalt = mix(asphalt, vec3(0.71, 0.73, 0.73), edgeLine * paint * 0.62);
    }
    return asphalt;
}

void main() {
    float distance = length(v_eyePosition);
    if (v_facade.z > 0.0 && coveredByPhoto(v_facade.xy)) discard;
    vec3 surface = v_color.rgb;
    if (v_st.y > -4096.0 && v_facade.z > 0.0) {
        surface = shadeFacade(surface, v_st, v_facade.z, distance);
    } else if (v_facade.z > 0.0) {
        vec4 imagery = buildingRoofPhoto(v_facade.xy, v_geographic);
        vec2 roofing = (v_geographic * 5200000.0) / vec2(0.40, 0.22);
        roofing.x += mod(floor(roofing.y), 2.0) * 0.5;
        float definition = 1.0 - smoothstep(0.22, 0.7, max(fwidth(roofing.x), fwidth(roofing.y)));
        float joints = smoothstep(0.035, 0.13, fract(roofing.y)) * smoothstep(0.02, 0.075, fract(roofing.x));
        surface *= 0.91 + (joints * 0.09 + surfaceNoise(floor(roofing)) * 0.06) * definition;
        if (imagery.a < 0.95) {
            bool houseRoof = v_facade.z < 1.5;
            vec2 roofUv = v_geographic * (5200000.0 / (houseRoof ? 3.0 : 1.805));
            surface = shadePhotoSurface(surface, roofUv, houseRoof ? 3.0 : 2.0, distance, 0.88);
        }
        surface = mix(surface, imagery.rgb, imagery.a);
    } else if (v_facade.z < 0.0 && v_st.y <= -2.0) {
        surface = shadeRoad(surface, vec2(v_st.x, -v_st.y - 3.0), v_facade.x, v_facade.y, -v_facade.z, distance);
    }
    float haze = smoothstep(650.0, 5500.0, distance) * 0.44;
    out_FragColor = vec4(mix(surface, vec3(0.59, 0.70, 0.80), haze), 1.0);
}`
