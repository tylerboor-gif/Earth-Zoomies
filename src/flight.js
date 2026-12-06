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
const longitudeDegrees = (angle) => ((angle + 180) % 360 + 360) % 360 - 180;

function approach(value, target, delta) {
  return value + clamp(target - value, -delta, delta);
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
    this.drop(options);
  }

  drop({ lat = this.lat ?? 0, lon = this.lon ?? 0, ground = 0, altitude = ground + 1200, heading = 0 } = {}) {
    this.lat = clamp(lat, -90, 90);
    this.lon = longitudeDegrees(lon);
    this.ground = ground;
    this.altitude = clamp(altitude, ground, MAX_ALTITUDE);
    this.heading = headingAngle(heading);
    this.pitch = -0.32;
    this.mode = this.altitude > ground + GROUND_EPSILON ? 'drop' : 'ground';
    this.hasLanded = this.mode === 'ground';
    this.forwardSpeed = 0;
    this.sideSpeed = 0;
    this.verticalSpeed = this.mode === 'drop' ? -38 : 0;
    this.groundSpeed = 0;
    this.speed = Math.abs(this.verticalSpeed);
    this.boom = 0;
    this.jumpHeld = false;
    this.impact = 0;
    this.launchGrace = 0;
    const air = airAtAltitude(this.altitude);
    this.airDensity = air.density;
    this.mach = this.speed / air.speedOfSound;
  }

  look(yawDelta, pitchDelta) {
    this.heading = headingAngle(this.heading + yawDelta);
    this.pitch = clamp(this.pitch + pitchDelta, -89 * RAD, 89 * RAD);
  }

  etaTo(target) {
    const distance = distanceBetween(this, target);
    if (distance < 1) return 0;
    if (this.groundSpeed < 0.1) return Infinity;
    const scale = this.mode === 'flight' ? FLIGHT_TIME_SCALE : 1;
    return distance / (this.groundSpeed * scale);
  }

  step(dt, input = {}, groundHeight = this.ground) {
    if (!Number.isFinite(dt) || dt <= 0) return;
    let jumpPressed = input.jumpPressed ?? (input.jump && !this.jumpHeld);
    this.jumpHeld = Boolean(input.jump);

    // Limit catch-up after leaving the tab and use short substeps near landing.
    const frame = Math.min(dt, 0.15);
    const substeps = Math.ceil(frame * 60);
    for (let index = 0; index < substeps; index += 1) {
      this.#advance(frame / substeps, input, groundHeight, jumpPressed);
      jumpPressed = false;
    }
  }

  #advance(dt, input, groundHeight, jumpPressed) {
    const oldAltitude = this.altitude;
    const oldGround = this.ground;
    const oldMach = this.mach;
    const forward = clamp(input.forward ?? 0, -1, 1);
    const strafe = clamp(input.strafe ?? 0, -1, 1);
    const wasGrounded = this.mode === 'ground';
    this.boom = Math.max(0, this.boom - dt * 1.35);
    this.impact = Math.max(0, this.impact - dt * 2.1);

    if (wasGrounded) this.#controlGround(dt, input.run, forward, strafe, jumpPressed);
    if (this.mode === 'drop') {
      const terminal = 90 + 45 * (1 - Math.exp(-Math.max(0, this.altitude) / 8500));
      this.verticalSpeed = Math.max(-terminal, this.verticalSpeed - GRAVITY * dt * 1.55);
    }
    if (this.mode === 'jump') this.verticalSpeed -= GRAVITY * dt;
    if (this.mode === 'flight') this.#controlFlight(dt, input, forward, strafe);

    // The time multiplier is only used for travel, leaving input response and
    // real-time effects independent of the pilot's compressed flight clock.
    const flightScale = this.mode === 'flight' ? FLIGHT_TIME_SCALE : 1;
    const horizontalForward = this.mode === 'flight' ? this.forwardSpeed * Math.cos(this.pitch) : this.forwardSpeed;
    const horizontalSpeed = Math.hypot(horizontalForward, this.sideSpeed);
    const arcRatio = EARTH_RADIUS / (EARTH_RADIUS + Math.max(0, this.altitude));
    this.groundSpeed = horizontalSpeed * arcRatio;

    if (horizontalSpeed > 0) {
      const direction = this.heading + Math.atan2(this.sideSpeed, horizontalForward);
      const destination = project(this.lat, this.lon, direction, this.groundSpeed * dt * flightScale);
      this.lat = destination.lat;
      this.lon = destination.lon;
      this.heading = headingAngle(this.heading + destination.bearing - direction);
    }

    const height = typeof groundHeight === 'function' ? groundHeight(this.lat, this.lon) : groundHeight;
    if (Number.isFinite(height)) this.ground = height;

    if (this.mode === 'ground') {
      this.altitude = this.ground;
    } else {
      if (wasGrounded) this.altitude = this.ground;
      this.altitude = Math.min(MAX_ALTITUDE, this.altitude + this.verticalSpeed * dt * flightScale);

      if (this.altitude >= MAX_ALTITUDE) this.verticalSpeed = Math.min(0, this.verticalSpeed);

      if (this.altitude <= this.ground + GROUND_EPSILON && (this.verticalSpeed <= 0 || this.altitude < this.ground)) {
        // A newly rendered elevation tile can put the player under its surface.
        // Correct that position without treating a stationary player as a crash.
        const terrainCorrection = this.ground - oldGround > 20 && oldAltitude < this.ground;
        this.#land(terrainCorrection ? Math.abs(this.verticalSpeed) : Math.hypot(this.verticalSpeed, horizontalSpeed));
      }
    }

    const air = airAtAltitude(this.altitude);
    this.airDensity = air.density;
    this.speed = Math.hypot(this.groundSpeed / arcRatio, this.verticalSpeed);
    this.mach = this.speed / air.speedOfSound;
    if (this.mode === 'flight' && oldMach < 1 && this.mach >= 1 && air.density >= 0.015) {
      this.boom = 1;
      this.boomCount += 1;
    }
  }

  #controlGround(dt, run, forward, strafe, jumpPressed) {
    const maxSpeed = run ? 8.6 : 3.2;
    const normalization = Math.max(1, Math.hypot(forward, strafe));
    this.forwardSpeed = approach(this.forwardSpeed, forward * maxSpeed / normalization, 24 * dt);
    this.sideSpeed = approach(this.sideSpeed, strafe * maxSpeed / normalization, 24 * dt);
    if (!jumpPressed) return;

    if (run && forward > 0.25 && this.forwardSpeed >= 3.25) {
      this.mode = 'flight';
      this.forwardSpeed = Math.max(12, this.forwardSpeed);
      this.verticalSpeed = 12;
      this.pitch = Math.max(this.pitch, 9 * RAD);
      this.launchGrace = 0.43;
    } else {
      this.mode = 'jump';
      this.verticalSpeed = 5.5;
    }
  }

  #controlFlight(dt, input, forward, strafe) {
    const nearSurface = Math.max(0, this.altitude - this.ground);
    const thinnerAir = 1 - Math.exp(-Math.max(0, this.altitude) / 12500);
    const cruise = 465 + 215 * thinnerAir;
    const boost = 1060 + 1140 * thinnerAir;

    if (input.brake) {
      this.forwardSpeed = approach(this.forwardSpeed, 0, (36 + Math.abs(this.forwardSpeed) * 2.1) * dt);
      this.sideSpeed = approach(this.sideSpeed, 0, (24 + Math.abs(this.sideSpeed) * 2.1) * dt);
    } else {
      if (forward > 0) {
        const target = forward * (input.run ? boost : cruise);
        const acceleration = input.run ? 124 : 55;
        this.forwardSpeed = approach(this.forwardSpeed, target, acceleration * dt);
      } else if (forward < 0) {
        this.forwardSpeed = approach(this.forwardSpeed, forward * 21, (32 + Math.abs(this.forwardSpeed) * 1.5) * dt);
      } else if (Number.isFinite(input.cruiseSpeed)) {
        this.forwardSpeed = approach(this.forwardSpeed, clamp(input.cruiseSpeed, 0, boost), 55 * dt);
      } else {
        this.forwardSpeed = approach(this.forwardSpeed, 0, (0.65 + Math.abs(this.forwardSpeed) * 0.055) * dt);
      }

      this.sideSpeed = approach(this.sideSpeed, strafe * (17 + Math.abs(this.forwardSpeed) * 0.1), 95 * dt);
    }

    const lift = Number(Boolean(input.ascend)) - Number(Boolean(input.descend));
    const hoverSpeed = lift < 0 ? clamp(nearSurface * 0.15, 3.8, 180) : 78;
    let verticalTarget = this.forwardSpeed * Math.sin(this.pitch) + lift * hoverSpeed;
    if (this.launchGrace > 0) {
      verticalTarget = Math.max(12, verticalTarget);
      this.launchGrace -= dt;
    }
    const response = 1 - Math.exp(-dt * (input.brake ? 8 : 5));
    this.verticalSpeed += (verticalTarget - this.verticalSpeed) * response;
  }

  #land(impactSpeed) {
    this.altitude = this.ground;
    this.mode = 'ground';
    this.hasLanded = true;
    this.forwardSpeed = 0;
    this.sideSpeed = 0;
    this.verticalSpeed = 0;
    this.groundSpeed = 0;
    this.impact = clamp((impactSpeed - 7) / 34, 0, 1);
    const highSpeedImpact = clamp((impactSpeed - 10) / 640, 0, 1);
    this.wear = clamp(this.wear + this.impact * 0.28 + highSpeedImpact * 0.14, 0, 1);
    this.launchGrace = 0;
  }
}
