// Positions use WGS84 geodetic degrees and ellipsoid heights in meters.
// Headings are clockwise from north and pitch is positive above the horizon.
export const EARTH_RADIUS = 6371008.8;
export const MAX_ALTITUDE = 145000;
export const FLIGHT_TIME_SCALE = 4;

const WGS84_MAJOR = 6378137;
const WGS84_FLATTENING = 1 / 298.257223563;
const WGS84_MINOR = WGS84_MAJOR * (1 - WGS84_FLATTENING);
const TAU = Math.PI * 2;
const RAD = Math.PI / 180;
const GROUND_EPSILON = 0.02;
const GRAVITY = 9.80665;
// The opening fall starts slowly and gains speed all the way down, harder than real gravity
// would, so that it can be felt in the dozen seconds it lasts. In m/s and m/s².
const PLUNGE = { start: 14, pull: 18, terminal: 270 };
const LAUNCH_DURATION = 0.72;
const WALL_SKIN = 0.48;
const WALL_REARM_DISTANCE = 1.8;
const MOTION_EPSILON = 1e-7;
const HOVER_HEIGHT = 1.15; // how far his boots stay off the water
// How fast he goes. Change these to retune the game; speeds are in m/s, times in seconds.
export const PACE = {
  walk: 3.2,
  sprint: 21.6, // three times a fast human sprint
  sprintBuild: 18, // m/s gained each second on the way to a sprint
  cruise: 75, // forward without Shift, low down. Then this much more well clear of the ground and in thin air:
  cruiseClear: 195,
  cruiseThin: 140,
  cruiseBuild: [15, 13], // m/s gained each second from a hover, and how much more once moving
  boost: 2120, // Shift's top speed, and how much more in thin air
  boostThin: 2280,
  // With Shift held his speed grows exponentially: what he gains doubles every so many seconds.
  // The head start sets how gently it begins, at about head start x 0.35 m/s gained in the first second for a 2 second doubling.
  boostDoubling: 2,
  boostHeadStart: 45,
};
// The parachute. Speeds are in m/s, heights in metres above whatever is under him, times in seconds.
export const CHUTE = {
  opensAt: 300, // where it opens by itself on the opening drop
  lowest: 12, // too low for it to be of any use
  inflation: 1.15,
  sink: 8, // hands off
  sinkHigh: 26, // how much faster he comes down from far up, where the air is thin
  dive: 1.45, // W: this much faster down, for speed ahead
  flare: 0.5, // S: this much slower down
  touchdown: 2.6, // he slows himself for the last few metres
  glide: 4,
  run: 16, // W
  turn: 1.15, // radians a second
};
const HARD_LANDING = 26; // coming down faster than this ends in a superhero landing
const RUN_OUT = PACE.sprint; // the fastest touchdown he can run off
const SPLASH_SPEED = 14; // falling faster than this breaks the surface

const atmosphere = [
  [0, 288.15, 1.225],
  [11000, 216.65, 0.364],
  [20000, 216.65, 0.088],
  [32000, 228.65, 0.0132],
  [47000, 270.65, 0.00143],
  [51000, 270.65, 0.00086],
  [71000, 214.65, 0.000064],
  [86000, 186.95, 0.00000696],
  [100000, 195.08, 0.00000056],
  [120000, 360, 0.000000022],
  [MAX_ALTITUDE, 580, 0.000000003],
];

const clamp = (value, minimum, maximum) => Math.max(minimum, Math.min(maximum, value));
const headingAngle = (angle) => ((angle % TAU) + TAU) % TAU;
const headingDifference = (target, from) => headingAngle(target - from + Math.PI) - Math.PI;
const longitudeDegrees = (angle) => ((angle + 180) % 360 + 360) % 360 - 180;

function approach(value, target, delta) {
  return value + clamp(target - value, -delta, delta);
}

function smoothRamp(value, minimum, maximum) {
  const progress = clamp((value - minimum) / (maximum - minimum), 0, 1);
  return progress * progress * (3 - 2 * progress);
}

function nearWall(position, wall) {
  const north = (position.lat - wall.lat) * RAD * EARTH_RADIUS;
  const east = longitudeDegrees(position.lon - wall.lon) * RAD * EARTH_RADIUS
    * Math.cos((position.lat + wall.lat) * RAD / 2);
  // During a fast slide, the next substep may start a full frame's travel
  // along (or up) the same plane despite remaining within its contact skin.
  return Math.abs(position.altitude - wall.altitude) < 165 && Math.hypot(east, north) < 165
    && Math.abs(east * wall.normalEast + north * wall.normalNorth) < WALL_REARM_DISTANCE;
}

function validWall(wall) {
  return Boolean(wall && Number.isFinite(wall.fraction) && wall.fraction >= 0 && wall.fraction <= 1);
}

function airAtAltitude(altitude) {
  const height = clamp(altitude, 0, MAX_ALTITUDE);
  const next = atmosphere.findIndex(([base]) => height <= base);
  const [floor, lowTemperature, lowDensity] = atmosphere[Math.max(0, next - 1)];
  const [ceiling, highTemperature, highDensity] = atmosphere[Math.max(1, next)];
  const fraction = (height - floor) / (ceiling - floor);
  const temperature = lowTemperature + fraction * (highTemperature - lowTemperature);
  const density = lowDensity * (highDensity / lowDensity) ** fraction;

  return { density, speedOfSound: Math.sqrt(1.4 * 287.05 * temperature) };
}

function sphericalDistance(from, to) {
  const phi1 = from.lat * RAD;
  const phi2 = to.lat * RAD;
  const longitudeDelta = longitudeDegrees(to.lon - from.lon) * RAD;
  const haversine = Math.sin((phi2 - phi1) / 2) ** 2
    + Math.cos(phi1) * Math.cos(phi2) * Math.sin(longitudeDelta / 2) ** 2;
  return EARTH_RADIUS * 2 * Math.asin(Math.sqrt(clamp(haversine, 0, 1)));
}

function correctionCoefficients(cosSquaredAzimuth) {
  const squaredAxisRatio = (WGS84_MAJOR ** 2 - WGS84_MINOR ** 2) / WGS84_MINOR ** 2;
  const uSquared = cosSquaredAzimuth * squaredAxisRatio;
  return {
    scale: 1 + uSquared / 16384 * (4096 + uSquared * (-768 + uSquared * (320 - 175 * uSquared))),
    correction: uSquared / 1024 * (256 + uSquared * (-128 + uSquared * (74 - 47 * uSquared))),
  };
}

function distanceCorrection(coefficient, sinArc, cosArc, cosMiddleArc) {
  const middle = cosMiddleArc ** 2;
  const sine = sinArc ** 2;
  return coefficient * sinArc * (cosMiddleArc + coefficient / 4 * (
    cosArc * (2 * middle - 1)
    - coefficient / 6 * cosMiddleArc * (4 * sine - 3) * (4 * middle - 3)
  ));
}

function inverseGeodesic(from, to) {
  // Vincenty's inverse solution converges quickly except near antipodal points.
  const reduced1 = Math.atan((1 - WGS84_FLATTENING) * Math.tan(from.lat * RAD));
  const reduced2 = Math.atan((1 - WGS84_FLATTENING) * Math.tan(to.lat * RAD));
  const sin1 = Math.sin(reduced1);
  const sin2 = Math.sin(reduced2);
  const cos1 = Math.cos(reduced1);
  const cos2 = Math.cos(reduced2);
  const longitudeDelta = longitudeDegrees(to.lon - from.lon) * RAD;
  let lambda = longitudeDelta;

  for (let iteration = 0; iteration < 32; iteration += 1) {
    const sinLambda = Math.sin(lambda);
    const cosLambda = Math.cos(lambda);
    const east = cos2 * sinLambda;
    const north = cos1 * sin2 - sin1 * cos2 * cosLambda;
    const sinArc = Math.hypot(east, north);
    if (sinArc === 0) return { distance: 0, bearing: 0 };
    const cosArc = sin1 * sin2 + cos1 * cos2 * cosLambda;
    const arc = Math.atan2(sinArc, cosArc);
    const sinAzimuth = cos1 * east / sinArc;
    const cosSquaredAzimuth = Math.max(0, 1 - sinAzimuth ** 2);
    const cosMiddleArc = cosSquaredAzimuth > 1e-14 ? cosArc - 2 * sin1 * sin2 / cosSquaredAzimuth : 0;
    const coefficient = WGS84_FLATTENING / 16 * cosSquaredAzimuth
      * (4 + WGS84_FLATTENING * (4 - 3 * cosSquaredAzimuth));

    const next = longitudeDelta + (1 - coefficient) * WGS84_FLATTENING * sinAzimuth * (
      arc + coefficient * sinArc * (cosMiddleArc + coefficient * cosArc * (2 * cosMiddleArc ** 2 - 1))
    );

    if (Math.abs(lambda - next) < 1e-12) {
      const { scale, correction } = correctionCoefficients(cosSquaredAzimuth);
      return {
        distance: WGS84_MINOR * scale * (arc - distanceCorrection(correction, sinArc, cosArc, cosMiddleArc)),
        bearing: headingAngle(Math.atan2(east, north)),
      };
    }

    lambda = next;
  }

  const phi1 = from.lat * RAD;
  const phi2 = to.lat * RAD;
  const east = Math.sin(longitudeDelta) * Math.cos(phi2);
  const north = Math.cos(phi1) * Math.sin(phi2) - Math.sin(phi1) * Math.cos(phi2) * Math.cos(longitudeDelta);
  return { distance: sphericalDistance(from, to), bearing: headingAngle(Math.atan2(east, north)) };
}

export function distanceBetween(from, to) {
  return inverseGeodesic(from, to).distance;
}

export function bearingBetween(from, to) {
  return inverseGeodesic(from, to).bearing;
}

function project(lat, lon, bearing, distance) {
  // Vincenty's direct solution also gives the course at the far end of the
  // arc, allowing the camera heading to travel correctly across a pole.
  const reduced = Math.atan((1 - WGS84_FLATTENING) * Math.tan(lat * RAD));
  const cosReduced = Math.cos(reduced);
  const sinReduced = Math.sin(reduced);
  const cosBearing = Math.cos(bearing);
  const sinBearing = Math.sin(bearing);
  const sinAzimuth = cosReduced * sinBearing;
  const cosSquaredAzimuth = Math.max(0, 1 - sinAzimuth ** 2);
  const firstArc = Math.atan2(Math.tan(reduced), cosBearing);
  const { scale, correction } = correctionCoefficients(cosSquaredAzimuth);
  const initialArc = distance / (WGS84_MINOR * scale);
  let arc = initialArc;

  for (let iteration = 0; iteration < 8; iteration += 1) {
    const delta = distanceCorrection(correction, Math.sin(arc), Math.cos(arc), Math.cos(2 * firstArc + arc));
    const next = initialArc + delta;
    const converged = Math.abs(arc - next) < 1e-12;
    arc = next;
    if (converged) break;
  }

  const sinArc = Math.sin(arc);
  const cosArc = Math.cos(arc);
  const cosMiddleArc = Math.cos(2 * firstArc + arc);
  const north = sinReduced * sinArc - cosReduced * cosArc * cosBearing;
  const longitudeArc = Math.atan2(sinArc * sinBearing, cosReduced * cosArc - sinReduced * sinArc * cosBearing);
  const coefficient = WGS84_FLATTENING / 16 * cosSquaredAzimuth
    * (4 + WGS84_FLATTENING * (4 - 3 * cosSquaredAzimuth));
  const longitudeDelta = longitudeArc - (1 - coefficient) * WGS84_FLATTENING * sinAzimuth * (
    arc + coefficient * sinArc * (cosMiddleArc + coefficient * cosArc * (2 * cosMiddleArc ** 2 - 1))
  );

  return {
    lat: Math.atan2(sinReduced * cosArc + cosReduced * sinArc * cosBearing,
      (1 - WGS84_FLATTENING) * Math.hypot(sinAzimuth, north)) / RAD,
    lon: longitudeDegrees(lon + longitudeDelta / RAD),
    bearing: Math.atan2(sinAzimuth, -north),
  };
}

export class Flight {
  constructor(options = {}) {
    this.wear = 0;
    this.boomCount = 0;
    this.secondBoomCount = 0;
    this.boomTier = 0;
    this.impactCount = 0;
    this.splashCount = 0;
    this.scuffCount = 0; // boots catching the ground at speed
    this.drop(options);
  }

  drop({
    lat = this.lat ?? 0,
    lon = this.lon ?? 0,
    ground = 0,
    altitude = ground + 1200,
    heading = 0,
    soft = false,
    cinematic = false,
    maxDropDrift = Infinity,
  } = {}) {
    this.lat = clamp(lat, -90, 90);
    this.lon = longitudeDegrees(lon);
    this.ground = ground;
    this.altitude = clamp(altitude, ground, MAX_ALTITUDE);
    this.heading = headingAngle(heading);
    this.pitch = -0.32;
    this.steeringHeading = this.heading;
    this.steeringPitch = 0;
    this.travelHeading = this.heading;
    this.travelPitch = 0;
    this.turnRate = 0;
    this.mode = this.altitude > ground + GROUND_EPSILON ? 'drop' : 'ground';
    this.hasLanded = this.mode === 'ground';
    this.forwardSpeed = 0;
    this.sideSpeed = 0;
    this.verticalSpeed = this.mode === 'drop' ? -38 : 0;
    this.groundSpeed = 0;
    this.travelTimeScale = 1;
    this.speed = Math.abs(this.verticalSpeed);
    this.acceleration = 0;
    this.boosting = false;
    this.braking = false;
    this.boom = 0;
    this.boomTier = 0;
    this.jumpHeld = false;
    this.impact = 0;
    this.impactKind = null;
    this.impactSpeed = 0;
    this.impactPause = 0;
    this.wallContacts = [];
    this.launchGrace = 0;
    this.launchProgress = 0;
    this.liftHeld = 0;
    this.overWater = false;
    this.submerged = 0;
    this.splash = 0;
    this.hoverTime = 0;
    this.softDrop = soft;
    this.cinematicDrop = cinematic && !soft && this.mode === 'drop';
    this.dropDrift = 0;
    this.crashHeading = this.heading;
    this.crashProgress = 0;
    this.crashStrength = 0;
    this.crashPhase = null;
    this.crashStyle = 'hero'; // or 'tumble' across water, or 'recoil' off a wall
    this.chute = 0; // how far his parachute has opened, from 0 to 1
    this.chuteCount = 0;
    this.chuteHoming = false;
    this.chuteUsed = false;
    this.boostReleased = false;
    this.brakes = 0;
    this.waterSkips = 0;
    this.crashDuration = 1;
    this.waitForThrottleRelease = false;

    if (this.cinematicDrop) {
      // Begin upwind, then tie horizontal drift to distance fallen so the drop
      // still reaches the selected location when the terrain is level.
      const fallHeight = this.altitude - this.ground;
      const windAngle = 0.115 + 0.035 * (0.5 + 0.5 * Math.sin(this.heading * 7));
      const startOffset = Math.min(fallHeight * windAngle, Math.max(0, maxDropDrift));
      this.dropDrift = startOffset / fallHeight;
      const start = project(this.lat, this.lon, this.heading + Math.PI, startOffset);
      this.lat = start.lat;
      this.lon = start.lon;
      this.crashHeading = headingAngle(start.bearing + Math.PI);
      this.verticalSpeed = -PLUNGE.start;
      this.forwardSpeed = -this.verticalSpeed * this.dropDrift;
      this.groundSpeed = this.forwardSpeed * EARTH_RADIUS / (EARTH_RADIUS + Math.max(0, this.altitude));
      this.speed = Math.hypot(this.forwardSpeed, this.verticalSpeed);
    }

    const air = airAtAltitude(this.altitude);
    this.airDensity = air.density;
    this.mach = this.speed / air.speedOfSound;
  }

  look(yawDelta, pitchDelta) {
    this.heading = headingAngle(this.heading + yawDelta);
    this.pitch = clamp(this.pitch + pitchDelta, -89 * RAD, 89 * RAD);
  }

  recover({ lat = this.lat, lon = this.lon, ground = this.ground, altitude = this.altitude } = {}) {
    this.drop({ lat, lon, ground, altitude: Math.max(altitude, ground + 2), heading: this.heading });
    this.mode = 'flight';
    this.hasLanded = true;
    this.pitch = 0;
    this.#stop();
    this.launchProgress = 1;
    this.speed = 0;
    this.mach = 0;
  }

  /** Opens his parachute, or cuts it away. He can do both as often as he likes. Returns what he did. */
  toggleParachute() {
    if (this.mode === 'chute') {
      this.#reframe(this.steeringHeading, this.heading);
      this.mode = 'drop';
      this.chute = 0;
      this.chuteHoming = false;
      this.softDrop = false;
      this.crashHeading = this.travelHeading;
      return 'cut';
    }
    if (!['flight', 'jump', 'drop'].includes(this.mode) || this.altitude - this.ground < CHUTE.lowest) return undefined;
    this.#openChute();
    return 'open';
  }

  #openChute() {
    if (this.mode === 'drop' && this.cinematicDrop) {
      // Hands off, he still comes down on the very spot the drop was aimed at.
      this.steeringHeading = this.crashHeading;
      this.sideSpeed = 0;
      this.chuteHoming = true;
    } else {
      if (this.mode === 'flight') this.forwardSpeed *= Math.cos(this.steeringPitch);
      else this.steeringHeading = this.heading;
      this.chuteHoming = false;
    }
    this.mode = 'chute';
    this.cinematicDrop = false;
    this.softDrop = false;
    this.boosting = false;
    this.launchGrace = 0;
    this.turnRate = 0;
    this.chute = 0;
    this.brakes = 0;
    this.chuteCount += 1;
    this.chuteUsed = true;
    this.boostReleased = false;
  }

  /** In flight and under a parachute his course is not simply where he looks. */
  get #steered() {
    return this.mode === 'flight' || this.mode === 'chute';
  }

  /** The same velocity, seen from another heading. */
  #reframe(from, to) {
    const turn = headingDifference(to, from), ahead = this.forwardSpeed;
    this.forwardSpeed = ahead * Math.cos(turn) + this.sideSpeed * Math.sin(turn);
    this.sideSpeed = this.sideSpeed * Math.cos(turn) - ahead * Math.sin(turn);
  }

  /** From a fall or a parachute straight into flight. The fall becomes a swoop. */
  #takeWing() {
    if (this.mode === 'chute') this.#reframe(this.steeringHeading, this.heading);
    const falling = this.verticalSpeed;
    this.#launch();
    this.verticalSpeed = falling;
    this.forwardSpeed = Math.max(this.forwardSpeed, -falling * 0.6);
    this.chute = 0;
    this.chuteHoming = false;
    this.softDrop = false;
  }

  etaTo(target) {
    const distance = distanceBetween(this, target);
    if (distance < 1) return 0;
    if (this.groundSpeed < 0.1) return Infinity;
    return distance / (this.groundSpeed * this.travelTimeScale);
  }

  /** The real ground turned out higher or lower than the drop assumed: keep the same distance left to fall. */
  correctDropGround(assumed, real) {
    if ((this.mode !== 'drop' && this.mode !== 'chute') || !Number.isFinite(real)) return false;
    this.altitude = clamp(this.altitude + real - assumed, real, MAX_ALTITUDE);
    this.ground = real;
    return true;
  }

  step(dt, input = {}, groundHeight = this.ground, traceBuildings, resolveInterior) {
    if (!Number.isFinite(dt) || dt <= 0) return;
    this.#recoverInterior(resolveInterior);
    let jumpPressed = input.jumpPressed ?? (input.jump && !this.jumpHeld);
    this.jumpHeld = Boolean(input.jump);
    this.overWater = Boolean(input.isWater?.(this.lat, this.lon));

    // Limit catch-up after leaving the tab and use short substeps near landing.
    const frame = Math.min(dt, 0.4);
    const substeps = Math.ceil(frame * 60);
    for (let index = 0; index < substeps; index += 1) {
      this.#advance(frame / substeps, input, groundHeight, traceBuildings, jumpPressed);
      jumpPressed = false;
    }
  }

  #advance(dt, input, groundHeight, traceBuildings, jumpPressed) {
    const oldAltitude = this.altitude;
    const oldGround = this.ground;
    const oldMach = this.mach;
    const oldSpeed = this.speed;
    const canMove = this.impactPause <= 0;
    const requestedForward = clamp(input.forward ?? 0, -1, 1);
    if (this.mode !== 'crash' && requestedForward <= 0 && !Number.isFinite(input.cruiseSpeed)) this.waitForThrottleRelease = false;
    const forward = canMove && (!this.waitForThrottleRelease || requestedForward < 0) ? requestedForward : 0;
    const strafe = canMove ? clamp(input.strafe ?? 0, -1, 1) : 0;
    const wasGrounded = this.mode === 'ground';
    const dropping = this.mode === 'drop';
    const crashing = this.mode === 'crash';
    const cinematicFall = dropping && this.cinematicDrop;
    let guidedMotion = cinematicFall || crashing;
    const readSurface = typeof groundHeight === 'function';
    const sampleAfterTravel = !dropping || cinematicFall;
    let height = readSurface ? undefined : groundHeight;
    if (readSurface && !sampleAfterTravel) height = groundHeight(this.lat, this.lon);
    this.impactPause = Math.max(0, this.impactPause - dt);
    this.boom = Math.max(0, this.boom - dt * 1.35);
    this.impact = Math.max(0, this.impact - dt * 2.1);
    if (this.mode !== 'flight') this.turnRate = 0;
    if (this.wallContacts.length) this.wallContacts = this.wallContacts.filter(wall => nearWall(this, wall));

    if (this.submerged > 0) {
      this.#holdUnder(dt);
      return;
    }
    if (wasGrounded && this.overWater) this.#hover(3);
    else if (wasGrounded) this.#controlGround(dt, input.run, forward, strafe, jumpPressed && canMove);
    else if (this.mode === 'jump' && jumpPressed && canMove) this.#launch();
    else if (this.mode === 'chute' || (dropping && !cinematicFall)) {
      // Space takes him back to flying. So does Shift + W, once it was let go since the parachute opened.
      if (!input.run || forward <= 0) this.boostReleased = true;
      if (jumpPressed || (this.boostReleased && input.run && forward > 0)) this.#takeWing();
    }
    if (this.mode === 'drop') {
      // A roof can stream in mid-drop. Use its current height before computing the flare.
      if (Number.isFinite(height)) this.ground = height;
      this.#controlDrop(dt, cinematicFall, forward, strafe);
      if (cinematicFall && input.autoChute && !this.chuteUsed && this.altitude - this.ground < CHUTE.opensAt) this.#openChute();
    }
    if (this.mode === 'chute') this.#controlChute(dt, forward, strafe, Number.isFinite(height) ? height : this.ground);
    if (crashing) this.#controlCrash(dt);
    if (this.mode === 'jump') {
      this.verticalSpeed -= GRAVITY * dt;
      // Enough say in the air to place a landing, never to stop dead.
      const reach = Math.max(3.2, Math.min(PACE.sprint, this.groundSpeed));
      if (forward) this.forwardSpeed = approach(this.forwardSpeed, forward * reach, 5 * dt);
      if (strafe) this.sideSpeed = approach(this.sideSpeed, strafe * reach, 5 * dt);
    }
    if (this.mode === 'flight') this.#controlFlight(dt, input, forward, strafe);
    this.boosting = this.mode === 'flight' && this.launchProgress > 0.6 && forward > 0 && Boolean(input.run) && !input.brake;
    this.braking = this.mode === 'flight' && Boolean(input.brake);

    guidedMotion &&= this.mode !== 'chute';
    const steeringHeading = this.#steered ? this.steeringHeading : this.heading;
    const horizontalForward = this.mode === 'flight' ? this.forwardSpeed * Math.cos(this.steeringPitch) : this.forwardSpeed;
    const horizontalSpeed = Math.hypot(horizontalForward, this.sideSpeed);
    // Time compression applies to both directions of travel only when there
    // is room to maneuver and the pilot is moving beyond precision speed.
    const clearance = oldAltitude - (Number.isFinite(height) ? height : oldGround);
    // It belongs to long hauls up high. Lower down it would drain the speed out of every swoop.
    const clearanceBlend = smoothRamp(clearance, 1200, 6500);
    const speedBlend = smoothRamp(Math.hypot(horizontalSpeed, this.verticalSpeed), 180, 600);
    const flightScale = this.mode === 'flight' ? 1 + (FLIGHT_TIME_SCALE - 1) * clearanceBlend * speedBlend : 1;
    const arcRatio = EARTH_RADIUS / (EARTH_RADIUS + Math.max(0, this.altitude));
    this.groundSpeed = horizontalSpeed * arcRatio;
    const travel = this.groundSpeed * dt * flightScale;
    let altitude = Math.min(MAX_ALTITUDE, oldAltitude + this.verticalSpeed * dt * flightScale);

    if (travel > MOTION_EPSILON) {
      const direction = guidedMotion ? this.crashHeading : steeringHeading + Math.atan2(this.sideSpeed, horizontalForward);
      altitude = this.#sweepWalls(direction, horizontalSpeed, dt * flightScale * arcRatio, altitude, traceBuildings, guidedMotion) ?? altitude;
    }

    if (readSurface && sampleAfterTravel) height = groundHeight(this.lat, this.lon);
    if (Number.isFinite(height)) this.ground = height;

    if (this.mode === 'ground') {
      if (this.ground < oldGround - 1.3 && travel > 0.005) {
        this.mode = 'jump';
        this.verticalSpeed = 0;
      } else {
        this.altitude = this.ground;
      }
    } else {
      if (wasGrounded && altitude > oldAltitude) altitude += clamp(this.ground - oldGround, -0.4, 0.6);
      this.altitude = Math.min(MAX_ALTITUDE, altitude);

      if (this.altitude >= MAX_ALTITUDE) this.verticalSpeed = Math.min(0, this.verticalSpeed);

      if (this.altitude <= this.ground + GROUND_EPSILON && (this.verticalSpeed <= 0 || this.altitude < this.ground)) {
        if (this.mode === 'crash' && input.isWater?.(this.lat, this.lon)) {
          this.altitude = this.ground;
          this.#skip();
        } else if (this.mode === 'crash') {
          this.altitude = this.ground;
          this.verticalSpeed = 0;
        } else {
          const rise = Math.max(0, this.ground - oldGround);
          const slope = travel > 0.01 ? rise / Math.hypot(rise, travel) : 0;
          // The normal velocity drives the impact. A shallow flying touchdown can also scrape at speed.
          const traction = this.mode === 'flight' ? Math.max(slope, 0.07) : slope;
          const impactSpeed = Math.hypot(Math.max(0, -this.verticalSpeed), this.groundSpeed / arcRatio * traction);
          if (input.isWater?.(this.lat, this.lon)) this.#meetWater(impactSpeed);
          else this.#land(impactSpeed, cinematicFall);
        }
      }
    }

    if (crashing && this.mode === 'crash' && this.crashProgress >= 1) {
      this.crashPhase = null;
      if (this.altitude <= this.ground + GROUND_EPSILON) {
        this.mode = 'ground';
        this.altitude = this.ground;
        this.#stop();
      } else if (this.impactKind === 'wall') {
        this.mode = 'flight';
        this.#stop();
        this.steeringHeading = this.heading;
        this.steeringPitch = 0;
      } else {
        this.mode = 'jump';
      }
    }

    const air = airAtAltitude(this.altitude);
    this.airDensity = air.density;
    this.travelTimeScale = this.mode === 'flight' ? flightScale : 1;
    this.speed = Math.hypot(this.groundSpeed / arcRatio, this.verticalSpeed);
    this.travelPitch = Math.atan2(this.verticalSpeed, this.groundSpeed / arcRatio);
    if (this.mode === 'crash' || (cinematicFall && this.mode === 'drop')) {
      this.travelHeading = this.crashHeading;
    } else {
      const facing = this.#steered ? this.steeringHeading : this.heading;
      const longitudinal = this.mode === 'flight' ? this.forwardSpeed * Math.cos(this.steeringPitch) : this.forwardSpeed;
      this.travelHeading = headingAngle(facing + Math.atan2(this.sideSpeed, longitudinal));
    }
    this.acceleration += (clamp((this.speed - oldSpeed) / dt, -190, 190) - this.acceleration) * (1 - Math.exp(-dt * 7));
    this.mach = this.speed / air.speedOfSound;
    if (this.mode === 'flight' && air.density >= 0.015) {
      if (oldMach < 3.2 && this.mach >= 3.2) {
        this.boom = 1;
        this.boomTier = 2;
        this.boomCount += 1;
        this.secondBoomCount += 1;
      } else if (oldMach < 1 && this.mach >= 1) {
        this.boom = 1;
        this.boomTier = 1;
        this.boomCount += 1;
      }
    }
  }

  #sweepWalls(direction, speed, reach, altitude, traceBuildings, guidedMotion) {
    let position = { lat: this.lat, lon: this.lon, altitude: this.altitude };
    let east = speed * Math.sin(direction);
    let north = speed * Math.cos(direction);
    let headingShift = 0;
    let blocked = false;
    let impactSpeed = 0;
    let impactEast = 0;
    let impactNorth = 0;
    let wallCrash = false;
    const startingSpeed = speed;

    // Verify a prior contact with a short probe so held input cannot build up
    // speed across the skin and hit the same wall again. If the wall ends, or
    // the player exits its vertical extent, the probe clears immediately.
    for (const contact of this.wallContacts) {
      const inwardSpeed = -(east * contact.normalEast + north * contact.normalNorth);
      if (inwardSpeed <= MOTION_EPSILON) continue;
      const probeDirection = Math.atan2(-contact.normalEast, -contact.normalNorth);
      const probeReach = WALL_SKIN + 0.08;
      const target = project(position.lat, position.lon, probeDirection, probeReach);
      const wall = traceBuildings?.(position, { lat: target.lat, lon: target.lon, altitude: position.altitude });
      if (!validWall(wall)) continue;

      east += inwardSpeed * contact.normalEast;
      north += inwardSpeed * contact.normalNorth;
      const surface = project(position.lat, position.lon, probeDirection, probeReach * wall.fraction);
      Object.assign(contact, { lat: surface.lat, lon: surface.lon, altitude: position.altitude });
      blocked = true;
    }
    if (blocked) {
      speed = Math.hypot(east, north);
      direction = Math.atan2(east, north);
    }

    // After contact, spend the rest of this step moving along the wall. A
    // second or third sweep also covers adjacent walls at a building corner.
    for (let sweep = 0; sweep < 3 && speed * reach > MOTION_EPSILON; sweep += 1) {
      const travel = speed * reach;
      const destination = project(position.lat, position.lon, direction, travel);
      const wall = traceBuildings?.(position, { lat: destination.lat, lon: destination.lon, altitude });
      const hit = validWall(wall);
      const magnitude = hit ? Math.hypot(wall.normalEast, wall.normalNorth) : 0;
      const normalEast = magnitude > 0 && Number.isFinite(magnitude) ? wall.normalEast / magnitude : -Math.sin(direction);
      const normalNorth = magnitude > 0 && Number.isFinite(magnitude) ? wall.normalNorth / magnitude : -Math.cos(direction);
      const inwardSpeed = -(east * normalEast + north * normalNorth);
      if (!hit || inwardSpeed <= MOTION_EPSILON) {
        position = destination;
        headingShift += destination.bearing - direction;
        east = speed * Math.sin(destination.bearing);
        north = speed * Math.cos(destination.bearing);
        break;
      }

      const contact = project(position.lat, position.lon, direction, travel * wall.fraction);
      const outside = project(contact.lat, contact.lon, Math.atan2(normalEast, normalNorth), WALL_SKIN);
      const contactHeight = position.altitude + (altitude - position.altitude) * wall.fraction;
      position = { lat: outside.lat, lon: outside.lon, altitude: contactHeight };
      headingShift += contact.bearing - direction;
      const newContact = this.#touchWall({ lat: contact.lat, lon: contact.lon, altitude: contactHeight }, normalEast, normalNorth);
      if (newContact) {
        impactSpeed = Math.hypot(impactSpeed, inwardSpeed);
        impactEast += inwardSpeed * normalEast;
        impactNorth += inwardSpeed * normalNorth;
      }

      east += inwardSpeed * normalEast;
      north += inwardSpeed * normalNorth;
      speed = Math.hypot(east, north);
      direction = Math.atan2(east, north);
      reach *= 1 - wall.fraction;
      blocked = true;
      wallCrash = this.mode === 'flight' && (impactSpeed >= 150 || (impactSpeed >= 64 && impactSpeed >= startingSpeed * 0.57));
      if (wallCrash) break;
    }

    this.lat = position.lat;
    this.lon = position.lon;
    this.heading = headingAngle(this.heading + headingShift);
    this.steeringHeading = headingAngle(this.steeringHeading + headingShift);
    if (guidedMotion) this.crashHeading = headingAngle(this.crashHeading + headingShift);
    if (blocked) this.#setWallVelocity(east, north, guidedMotion);
    // Under a parachute he only brushes along the wall.
    if (impactSpeed > 0 && this.mode !== 'crash' && this.mode !== 'chute') {
      this.#recordImpact(impactSpeed, 'wall');
      if (wallCrash) {
        this.#startCrash(impactSpeed, Math.atan2(impactEast, impactNorth), clamp(this.verticalSpeed * 0.55, -16, 4),
          clamp(impactSpeed * 0.09, 4.5, 16), 'recoil');
        return position.altitude;
      }
    }
  }

  #touchWall(position, normalEast, normalNorth) {
    const prior = this.wallContacts.findIndex(wall => nearWall(position, wall)
      && normalEast * wall.normalEast + normalNorth * wall.normalNorth > 0.94);
    const contact = { ...position, normalEast, normalNorth };
    if (prior >= 0) {
      this.wallContacts[prior] = contact;
      return false;
    }
    this.wallContacts.push(contact);
    return true;
  }

  #setWallVelocity(east, north, guidedMotion) {
    const speed = Math.hypot(east, north);
    this.groundSpeed = speed < MOTION_EPSILON ? 0 : speed * EARTH_RADIUS / (EARTH_RADIUS + Math.max(0, this.altitude));
    if (guidedMotion) {
      this.forwardSpeed = this.groundSpeed === 0 ? 0 : speed;
      this.sideSpeed = 0;
      if (speed >= MOTION_EPSILON) this.crashHeading = headingAngle(Math.atan2(east, north));
      if (this.mode === 'drop') this.dropDrift = this.forwardSpeed / Math.max(1, -this.verticalSpeed);
    } else {
      const flight = this.mode === 'flight';
      const heading = this.#steered ? this.steeringHeading : this.heading;
      const pitchFactor = flight ? Math.max(0.08, Math.cos(this.steeringPitch)) : 1;
      this.forwardSpeed = (east * Math.sin(heading) + north * Math.cos(heading)) / pitchFactor;
      this.sideSpeed = east * Math.cos(heading) - north * Math.sin(heading);
    }
    if (this.groundSpeed === 0) this.boosting = false;
  }

  #recoverInterior(resolveInterior) {
    if (!resolveInterior) return;
    const resolved = resolveInterior({ lat: this.lat, lon: this.lon, altitude: this.altitude });
    if (!resolved || !Number.isFinite(resolved.lat) || !Number.isFinite(resolved.lon)) return;

    const { bearing, distance } = inverseGeodesic(this, resolved);
    this.lat = clamp(resolved.lat, -90, 90);
    this.lon = longitudeDegrees(resolved.lon);
    if (Number.isFinite(resolved.altitude)) {
      if (resolved.altitude > this.altitude) this.verticalSpeed = Math.max(0, this.verticalSpeed);
      else if (resolved.altitude < this.altitude) this.verticalSpeed = Math.min(0, this.verticalSpeed);
      this.altitude = Math.min(MAX_ALTITUDE, resolved.altitude);
    }
    if (distance <= MOTION_EPSILON) return;

    const magnitude = Math.hypot(resolved.normalEast, resolved.normalNorth);
    const hasNormal = Number.isFinite(magnitude) && magnitude > 0;
    const normalEast = hasNormal ? resolved.normalEast / magnitude : Math.sin(bearing);
    const normalNorth = hasNormal ? resolved.normalNorth / magnitude : Math.cos(bearing);
    const guidedMotion = this.mode === 'crash' || (this.mode === 'drop' && this.cinematicDrop);
    const flight = this.mode === 'flight';
    const heading = guidedMotion ? this.crashHeading : this.#steered ? this.steeringHeading : this.heading;
    const forward = flight ? this.forwardSpeed * Math.cos(this.steeringPitch) : this.forwardSpeed;
    const east = forward * Math.sin(heading) + this.sideSpeed * Math.cos(heading);
    const north = forward * Math.cos(heading) - this.sideSpeed * Math.sin(heading);
    const inwardSpeed = Math.max(0, -(east * normalEast + north * normalNorth));
    this.#setWallVelocity(east + inwardSpeed * normalEast, north + inwardSpeed * normalNorth, guidedMotion);
    this.#touchWall({ lat: this.lat, lon: this.lon, altitude: this.altitude }, normalEast, normalNorth);
  }

  #controlDrop(dt, cinematicFall, forward, strafe) {
    const thinAir = 1 - Math.exp(-Math.max(0, this.altitude) / 8500);
    if (cinematicFall) {
      this.verticalSpeed -= PLUNGE.pull * (1 - (this.verticalSpeed / PLUNGE.terminal) ** 2) * dt;
      this.forwardSpeed = -this.verticalSpeed * this.dropDrift;
    } else {
      const terminal = 90 + 45 * thinAir;
      // Spread out like a skydiver he can track across the ground a little.
      const drag = Math.exp(-dt * 0.35);
      if (forward || this.forwardSpeed > 40) this.forwardSpeed = this.forwardSpeed > 40 ? this.forwardSpeed * drag : approach(this.forwardSpeed, forward * 24, 14 * dt);
      if (strafe || Math.abs(this.sideSpeed) > 40) this.sideSpeed = Math.abs(this.sideSpeed) > 40 ? this.sideSpeed * drag : approach(this.sideSpeed, strafe * 18, 14 * dt);
      this.verticalSpeed = Math.max(-terminal, this.verticalSpeed - GRAVITY * dt * 1.55);
      if (this.softDrop) {
        const clearance = Math.max(0, this.altitude - this.ground);
        this.verticalSpeed = Math.max(this.verticalSpeed, -Math.sqrt(28 + 36 * clearance));
      }
    }
  }

  #controlChute(dt, forward, strafe, ground) {
    this.ground = ground;
    this.chute = Math.min(1, this.chute + dt / CHUTE.inflation);
    if (forward || strafe) this.chuteHoming = false;
    const clearance = Math.max(0, this.altitude - ground);
    const full = smoothRamp(this.chute, 0.15, 0.95);

    // The canopy swings round to where he looks, and A and D pull it round.
    if (!this.chuteHoming) {
      this.heading = headingAngle(this.heading + strafe * CHUTE.turn * full * dt);
      const wanted = clamp(headingDifference(this.heading, this.steeringHeading) * 2.4, -CHUTE.turn, CHUTE.turn) * full;
      this.turnRate = (this.chuteTurn ?? 0) + (wanted - (this.chuteTurn ?? 0)) * (1 - Math.exp(-dt * 3.2));
    } else this.turnRate = 0;
    this.chuteTurn = this.turnRate;
    this.steeringHeading = headingAngle(this.steeringHeading + this.turnRate * dt);

    const flaring = 1 - smoothRamp(clearance, 1.5, 11);
    this.brakes += (Math.max(-forward, flaring) - this.brakes) * (1 - Math.exp(-dt * 4));
    const cruising = (CHUTE.sink + CHUTE.sinkHigh * smoothRamp(clearance, 350, 3500))
      * (forward > 0 ? 1 + (CHUTE.dive - 1) * forward : 1 + (1 - CHUTE.flare) * forward) * (1 + 0.25 * Math.abs(this.turnRate) / CHUTE.turn);
    const sink = cruising + (CHUTE.touchdown - cruising) * flaring;
    this.verticalSpeed -= GRAVITY * (1 - full) * dt;
    this.verticalSpeed += (-sink - this.verticalSpeed) * (1 - Math.exp(-dt * 3.2 * full));
    // Opened late, it still catches him in time.
    if (this.chute > 0.3) this.verticalSpeed = Math.max(this.verticalSpeed, -Math.sqrt(sink ** 2 + 110 * clearance));

    if (this.chuteHoming) this.forwardSpeed = -this.verticalSpeed * this.dropDrift;
    else {
      const ahead = (forward > 0 ? CHUTE.glide + (CHUTE.run - CHUTE.glide) * forward : CHUTE.glide * (1 + forward * 0.85)) * (1 - 0.55 * flaring);
      const catches = 1 - Math.exp(-dt * (this.forwardSpeed > ahead + 12 ? 2.6 : 1.5) * full);
      this.forwardSpeed += (ahead - this.forwardSpeed) * catches;
      this.sideSpeed *= 1 - catches;
    }
  }

  #controlCrash(dt) {
    this.crashProgress = Math.min(1, this.crashProgress + dt / this.crashDuration);
    // Skipping across water lasts as long as the speed does.
    // Skipped ashore, he gets up like after any other fall.
    if (this.impactKind === 'water' && (this.overWater || this.altitude > this.ground + GROUND_EPSILON)) this.crashProgress = Math.min(this.crashProgress, 0.4);
    const airborne = this.altitude > this.ground + GROUND_EPSILON || this.verticalSpeed > 0;
    const [held, rising] = { hero: [0.2, 0.68], recoil: [0.35, 0.6], tumble: [0.58, 0.78] }[this.crashStyle];
    this.crashPhase = this.crashProgress < held ? 'rebound' : this.crashProgress < rising ? 'stunned' : 'recovering';
    const friction = { hero: 34, recoil: 12, tumble: airborne ? 2.2 : this.crashPhase === 'rebound' ? 9 : 34 }[this.crashStyle];
    this.forwardSpeed = approach(this.forwardSpeed, 0, friction * dt);
    if (!airborne) return;
    // Knocked off a wall he catches himself in the air.
    if (this.crashStyle === 'recoil') this.verticalSpeed += (-2 * (1 - this.crashProgress) - this.verticalSpeed) * (1 - Math.exp(-dt * 3));
    else this.verticalSpeed -= GRAVITY * dt;
  }

  #controlGround(dt, run, forward, strafe, jumpPressed) {
    const maxSpeed = run ? PACE.sprint : PACE.walk;
    const normalization = Math.max(1, Math.hypot(forward, strafe));
    // Quick off the mark, then building to a sprint, with a few steps to pull up.
    const gain = PACE.sprintBuild + 4 * smoothRamp(PACE.walk - this.groundSpeed, 0, PACE.walk);
    const stop = 20 + 0.7 * this.groundSpeed;
    const toward = (now, goal) => approach(now, goal, (Math.abs(goal) > Math.abs(now) && goal * now >= 0 ? gain : stop) * dt);
    this.forwardSpeed = toward(this.forwardSpeed, forward * maxSpeed / normalization);
    this.sideSpeed = toward(this.sideSpeed, strafe * maxSpeed / normalization);
    if (!jumpPressed) return;

    if (run && (forward > 0.25 || Math.abs(strafe) > 0.25 || this.forwardSpeed > 4)) {
      this.#launch();
    } else {
      this.mode = 'jump';
      this.verticalSpeed = 5.5;
    }
  }

  #launch() {
    this.mode = 'flight';
    // Aim a little above the horizon so a launch never noses back into the ground.
    this.pitch = Math.max(this.pitch, 5 * RAD);
    this.forwardSpeed = Math.max(6, this.forwardSpeed);
    this.verticalSpeed = Math.max(5.5, this.verticalSpeed);
    this.steeringHeading = this.heading;
    this.steeringPitch = Math.max(this.pitch, 3 * RAD);
    this.launchGrace = LAUNCH_DURATION;
    this.launchProgress = 0;
  }

  #controlFlight(dt, input, forward, strafe) {
    const nearSurface = Math.max(0, this.altitude - this.ground);
    const thinnerAir = 1 - Math.exp(-Math.max(0, this.altitude) / 12500);
    // Low down, plain forward settles at a speed he can steer between buildings.
    const cruise = PACE.cruise + PACE.cruiseClear * smoothRamp(nearSurface, 90, 2600) + PACE.cruiseThin * thinnerAir;
    const boost = PACE.boost + PACE.boostThin * thinnerAir;
    this.launchProgress = 1 - Math.max(0, this.launchGrace) / LAUNCH_DURATION;
    const launchBlend = 0.55 + 0.45 * this.launchProgress;
    const speed = Math.hypot(this.forwardSpeed, this.sideSpeed);
    // At speed, A and D carve a turn instead of sliding sideways.
    const carve = strafe * smoothRamp(this.forwardSpeed, 14, 80) * (0.26 + 0.84 / (1 + speed / 260));
    if (!input.brake) this.heading = headingAngle(this.heading + carve * dt);
    const steeringResponse = 1 - Math.exp(-dt * (2.9 + 4.6 / (1 + speed / 90)));
    const turnLimit = 0.46 + 2.9 / (1 + speed / 130);
    // He has to roll into a turn before it bites.
    const wantedTurn = clamp(headingDifference(this.heading, this.steeringHeading) * steeringResponse / dt, -turnLimit, turnLimit);
    this.turnRate += (wantedTurn - this.turnRate) * (1 - Math.exp(-dt * 13));
    const turn = this.turnRate * dt;
    this.steeringHeading = headingAngle(this.steeringHeading + turn);
    // Turning points him somewhere new, but he is still travelling the old way until the air catches him.
    const oldForward = this.forwardSpeed;
    this.forwardSpeed = oldForward * Math.cos(turn) + this.sideSpeed * Math.sin(turn);
    this.sideSpeed = this.sideSpeed * Math.cos(turn) - oldForward * Math.sin(turn);
    const pitchStep = (this.pitch - this.steeringPitch) * steeringResponse;
    this.steeringPitch += clamp(pitchStep, -turnLimit * 0.9 * dt, turnLimit * 0.9 * dt);

    // Dives gather speed and climbs spend it, but only while he is moving.
    if (!input.brake && this.forwardSpeed > 20) {
      this.forwardSpeed -= Math.sin(this.steeringPitch) * 15 * smoothRamp(this.forwardSpeed, 20, 90) * dt;
    }

    // Letting go at speed is a long glide. Letting go when slow gathers him into a hover,
    // unless he is coming down to land, which he does on the run.
    const settle = input.descend ? 0 : 10 * (1 - smoothRamp(speed, 8, 62));
    if (input.brake) {
      this.forwardSpeed = approach(this.forwardSpeed, 0, (24 + Math.abs(this.forwardSpeed) * 1.9) * dt);
      this.sideSpeed = approach(this.sideSpeed, 0, (17 + Math.abs(this.sideSpeed) * 2.1) * dt);
    } else {
      if (forward > 0) {
        const target = forward * (input.run ? boost : cruise);
        const ready = 1 - Math.exp(-speed / 44);
        // The faster he already goes, the more Shift adds: gentle from a hover, ferocious past Mach 1.
        const surge = (Math.max(0, this.forwardSpeed) + PACE.boostHeadStart) * Math.LN2 / PACE.boostDoubling;
        const acceleration = (input.run ? surge : PACE.cruiseBuild[0] + PACE.cruiseBuild[1] * ready) * launchBlend;
        // Speed from a dive or a boost bleeds away slowly, so a swoop carries through.
        const bleed = 5 + 0.13 * Math.max(0, this.forwardSpeed - target);
        this.forwardSpeed = approach(this.forwardSpeed, target, (this.forwardSpeed > target ? bleed : acceleration) * dt);
      } else if (forward < 0) {
        this.forwardSpeed = approach(this.forwardSpeed, forward * 12, (16 + Math.abs(this.forwardSpeed) * 0.85) * dt);
      } else if (!this.waitForThrottleRelease && Number.isFinite(input.cruiseSpeed)) {
        this.forwardSpeed = approach(this.forwardSpeed, clamp(input.cruiseSpeed, 0, boost), 55 * dt);
      } else {
        this.forwardSpeed = approach(this.forwardSpeed, 0, (2.4 + Math.abs(this.forwardSpeed) * 0.1 + settle) * dt);
      }

      const lateralTarget = strafe * (9 + Math.abs(this.forwardSpeed) * 0.16);
      // Loose and drifting while slow, planted once he is moving.
      const grip = 2.6 + 3.2 * smoothRamp(speed, 40, 260);
      const oldSide = this.sideSpeed;
      this.sideSpeed += (lateralTarget - oldSide) * (1 - Math.exp(-dt * (strafe ? Math.max(3.4, grip) : grip)));
      // A drift he recovers from turns back into forward speed, less a little for the scrub.
      const recovered = oldSide ** 2 - this.sideSpeed ** 2;
      if (recovered > 0 && this.forwardSpeed > 15) {
        const regained = Math.sqrt(this.forwardSpeed ** 2 + recovered) - this.forwardSpeed;
        this.forwardSpeed += regained * 0.9 * smoothRamp(this.forwardSpeed, 15, 45);
      }
      if (Math.abs(this.sideSpeed) < 0.004) this.sideSpeed = 0;
    }

    const lift = Number(Boolean(input.ascend)) - Number(Boolean(input.descend));
    // A tap nudges him up or down; holding on builds to the full rate.
    this.liftHeld = lift && lift === Math.sign(this.liftHeld) ? clamp(this.liftHeld + lift * dt, -1, 1) : lift * dt;
    const build = 0.4 + 0.6 * Math.max(smoothRamp(Math.abs(this.liftHeld), 0.08, 0.5), smoothRamp(speed, 20, 60));
    const hoverSpeed = build * (lift < 0 ? clamp(2.6 + nearSurface * 0.42, 3.2, 150) : 22 + 42 * clamp(speed / 100, 0, 1));
    const attitudeAuthority = clamp(speed / 38, 0, 1);
    const inclinedLift = input.brake ? 0 : this.forwardSpeed * Math.sin(this.steeringPitch) * attitudeAuthority;
    let verticalTarget = inclinedLift + lift * hoverSpeed * launchBlend;
    if (this.launchGrace > 0) {
      verticalTarget = Math.max(4 + 8 * Math.min(1, this.launchGrace / 0.38), verticalTarget);
      this.launchGrace -= dt;
    }
    // Water pushes back: he skims and hovers on a cushion unless he really dives at it.
    const idle = !lift && speed < 8;
    if (this.overWater && nearSurface < (idle ? 7 : 4) && verticalTarget > -Math.max(SPLASH_SPEED, speed * 0.17)) {
      this.hoverTime += dt;
      const rest = HOVER_HEIGHT + (idle ? 0.13 * Math.sin(this.hoverTime * 1.9) : 0);
      const cushion = Math.max(-2.6, (rest - nearSurface) * 3.4);
      verticalTarget = idle ? cushion : Math.max(verticalTarget, cushion);
      // It stiffens as the gap closes, so a shallow skim never clips a swell.
      this.verticalSpeed = Math.max(this.verticalSpeed, (0.6 - nearSurface) * 6);
    }
    // He stops rising or sinking promptly when slow, and pulls out of a dive with some urgency.
    const settling = !lift && this.launchGrace <= 0 ? 2.6 * (1 - smoothRamp(speed, 15, 50)) : 0;
    const pullUp = this.verticalSpeed < 0 && verticalTarget > this.verticalSpeed ? 1.9 * smoothRamp(speed, 40, 90) : 0;
    const response = 1 - Math.exp(-dt * (input.brake ? 6.5 : 3.35 + settling + pullUp));
    this.verticalSpeed += (verticalTarget - this.verticalSpeed) * response;
    if (Math.abs(this.verticalSpeed) < 0.003 && verticalTarget === 0) this.verticalSpeed = 0;
  }

  /** Take to the air in place, without the kick of a launch. */
  #hover(rise) {
    this.mode = 'flight';
    this.crashPhase = null;
    this.launchGrace = 0;
    this.launchProgress = 1;
    this.turnRate = 0;
    this.steeringHeading = this.heading;
    this.steeringPitch = 0;
    this.pitch = Math.max(this.pitch, -0.12);
    this.verticalSpeed = rise;
  }

  #meetWater(impactSpeed) {
    const falling = Math.max(0, -this.verticalSpeed);
    this.hasLanded = true;
    this.overWater = true;
    if (falling < SPLASH_SPEED || (this.mode === 'drop' && this.softDrop)) {
      this.altitude = this.ground + 0.05;
      if (falling > 5) this.#makeSplash(falling / 60);
      if (this.mode === 'flight') this.verticalSpeed = Math.max(2.4, falling * 0.25);
      else this.#hover(2.4);
      return;
    }
    const across = this.groundSpeed;
    const heading = this.mode === 'drop' && this.cinematicDrop ? this.crashHeading : this.travelHeading;
    this.altitude = this.ground;
    // Water is kinder to the suit than rock.
    this.#recordImpact(Math.max(8, impactSpeed * 0.5), 'water');
    this.impactSpeed = Math.hypot(falling, across);
    this.#startCrash(impactSpeed, heading, 0, across, 'tumble');
    this.#makeSplash(0.3 + falling / 130);
    // Come in fast and flat and he skips like a stone.
    if (across > 45 && across > falling * 1.7) {
      this.verticalSpeed = clamp(falling * 0.15 + across * 0.014, 4, 7.5);
      this.forwardSpeed = Math.min(across * 0.62, 150);
    } else {
      this.#sink();
    }
  }

  /** Each touch in a tumble across the water: skip again, or go under. */
  #skip() {
    const falling = Math.max(0, -this.verticalSpeed);
    this.crashProgress = Math.min(this.crashProgress, 0.4);
    if (this.forwardSpeed > 17 && this.waterSkips < 8) {
      this.waterSkips += 1;
      this.verticalSpeed = clamp(falling * 0.74, 2.2, 7);
      this.forwardSpeed *= 0.64;
      this.#makeSplash(0.14 + this.forwardSpeed / 260);
    } else {
      this.#makeSplash(0.3 + falling / 90);
      this.#sink();
    }
  }

  #sink() {
    this.#stop();
    this.impactKind = 'water';
    this.submerged = 0.85 + 0.5 * this.crashStrength;
    this.crashPhase = 'stunned';
    this.crashProgress = 0.6;
  }

  #holdUnder(dt) {
    this.submerged = Math.max(0, this.submerged - dt);
    this.altitude = this.ground;
    this.speed = this.groundSpeed = this.mach = 0;
    this.acceleration = 0;
    if (this.submerged > 0) return;
    // Up he pops, like a cork.
    this.#hover(11.5);
    this.altitude = this.ground + 0.1;
    this.waitForThrottleRelease = true;
    this.#makeSplash(0.42);
  }

  #makeSplash(strength) {
    this.splash = clamp(strength, 0.05, 1);
    this.splashCount += 1;
  }

  #stop() {
    this.forwardSpeed = 0;
    this.sideSpeed = 0;
    this.verticalSpeed = 0;
    this.groundSpeed = 0;
    this.boosting = false;
    this.braking = false;
    this.launchGrace = 0;
  }

  #recordImpact(speed, kind) {
    const threshold = kind === 'wall' ? 4.5 : 7;
    if (speed <= threshold) return;
    const force = clamp((speed - threshold) / 32, 0, 1);
    const severe = clamp((speed - threshold) / 650, 0, 1);
    this.impact = Math.max(this.impact, force);
    if (kind !== 'wall') this.impactPause = Math.max(this.impactPause, 0.1 + 0.24 * force);
    this.impactKind = kind;
    this.impactSpeed = speed;
    this.impactCount += 1;
    this.wear = clamp(this.wear + force ** 2 * 0.031 + severe * 0.045, 0, 1);
  }

  #land(impactSpeed, cinematicFall) {
    const chute = this.mode === 'chute';
    const hard = cinematicFall && !chute ? true : !this.softDrop && impactSpeed >= HARD_LANDING;
    const scuffing = this.mode === 'flight' && !hard && this.groundSpeed > RUN_OUT;
    const slide = clamp(this.groundSpeed * 0.2, 0, 14);
    this.altitude = this.ground;
    this.hasLanded = true;
    this.chute = 0;
    if (hard) {
      // Down on one knee and one fist, skidding if he came in fast.
      const heading = this.travelHeading;
      this.#recordImpact(Math.min(impactSpeed, 14), 'landing');
      this.impactSpeed = impactSpeed;
      this.impact = clamp((impactSpeed - 7) / 36, 0.35, 1);
      this.#startCrash(impactSpeed, heading, 0, slide, 'hero', cinematicFall);
    } else if (scuffing) {
      // Too fast to put his feet down: his boots scuff the ground and he skims on.
      this.altitude = this.ground + 0.04;
      this.verticalSpeed = 1.4 - Math.min(0, this.verticalSpeed) * 0.3;
      this.steeringPitch = Math.max(this.steeringPitch, 0);
      this.forwardSpeed *= 0.94;
      this.sideSpeed *= 0.8;
      this.scuffCount += 1;
    } else {
      if (!chute) this.#recordImpact(impactSpeed, 'landing');
      // Land running, whichever way he was going.
      const pace = this.mode === 'drop' ? 0 : Math.min(this.groundSpeed, RUN_OUT);
      const drift = this.travelHeading - this.heading;
      this.mode = 'ground';
      this.#stop();
      this.forwardSpeed = pace * Math.cos(drift);
      this.sideSpeed = pace * Math.sin(drift);
    }
  }

  #startCrash(impactSpeed, heading, verticalSpeed, slide, style, cinematic = false) {
    this.#stop();
    this.mode = 'crash';
    this.turnRate = 0;
    this.crashHeading = headingAngle(heading);
    this.crashStrength = clamp((impactSpeed - 7) / 105, 0, 1);
    this.crashStyle = style;
    this.waterSkips = 0;
    this.crashDuration = { hero: 1.28, recoil: 1.1, tumble: 2.35 + this.crashStrength * 0.85 }[style];
    this.crashProgress = 0;
    this.crashPhase = 'rebound';
    this.verticalSpeed = verticalSpeed;
    this.forwardSpeed = slide;
    this.waitForThrottleRelease = !cinematic;
  }
}
