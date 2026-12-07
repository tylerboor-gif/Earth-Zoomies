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
const CRASH_DURATION = 1.8;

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
    this.impactCount = 0;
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
    this.mode = this.altitude > ground + GROUND_EPSILON ? 'drop' : 'ground';
    this.hasLanded = this.mode === 'ground';
    this.forwardSpeed = 0;
    this.sideSpeed = 0;
    this.verticalSpeed = this.mode === 'drop' ? -38 : 0;
    this.groundSpeed = 0;
    this.speed = Math.abs(this.verticalSpeed);
    this.acceleration = 0;
    this.boosting = false;
    this.boom = 0;
    this.jumpHeld = false;
    this.impact = 0;
    this.impactKind = null;
    this.impactSpeed = 0;
    this.impactPause = 0;
    this.launchGrace = 0;
    this.softDrop = soft;
    this.cinematicDrop = cinematic && !soft && this.mode === 'drop';
    this.dropDrift = 0;
    this.crashHeading = this.heading;
    this.crashProgress = 0;
    this.crashStrength = 0;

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
      this.verticalSpeed = -115;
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

  etaTo(target) {
    const distance = distanceBetween(this, target);
    if (distance < 1) return 0;
    if (this.groundSpeed < 0.1) return Infinity;
    const scale = this.mode === 'flight' ? FLIGHT_TIME_SCALE : 1;
    return distance / (this.groundSpeed * scale);
  }

  step(dt, input = {}, groundHeight = this.ground, traceBuildings) {
    if (!Number.isFinite(dt) || dt <= 0) return;
    let jumpPressed = input.jumpPressed ?? (input.jump && !this.jumpHeld);
    this.jumpHeld = Boolean(input.jump);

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
    const forward = canMove ? clamp(input.forward ?? 0, -1, 1) : 0;
    const strafe = canMove ? clamp(input.strafe ?? 0, -1, 1) : 0;
    const wasGrounded = this.mode === 'ground';
    const dropping = this.mode === 'drop';
    const crashing = this.mode === 'crash';
    const cinematicFall = dropping && this.cinematicDrop;
    const readSurface = typeof groundHeight === 'function';
    const sampleAfterTravel = !dropping || cinematicFall;
    let height = readSurface ? undefined : groundHeight;
    if (readSurface && !sampleAfterTravel) height = groundHeight(this.lat, this.lon);
    this.impactPause = Math.max(0, this.impactPause - dt);
    this.boom = Math.max(0, this.boom - dt * 1.35);
    this.impact = Math.max(0, this.impact - dt * 2.1);

    if (wasGrounded) this.#controlGround(dt, input.run, forward, strafe, jumpPressed && canMove);
    else if (this.mode === 'jump' && jumpPressed && canMove) this.#launch();
    if (dropping) {
      // A roof can stream in mid-drop. Use its current height before computing the flare.
      if (Number.isFinite(height)) this.ground = height;
      this.#controlDrop(dt, cinematicFall);
    }
    if (crashing) this.#controlCrash(dt);
    if (this.mode === 'jump') this.verticalSpeed -= GRAVITY * dt;
    if (this.mode === 'flight') this.#controlFlight(dt, input, forward, strafe);
    this.boosting = this.mode === 'flight' && forward > 0 && Boolean(input.run) && !input.brake;

    // The time multiplier is only used for travel, leaving input response and
    // real-time effects independent of the pilot's compressed flight clock.
    const flightScale = this.mode === 'flight' ? FLIGHT_TIME_SCALE : 1;
    const horizontalForward = this.mode === 'flight' ? this.forwardSpeed * Math.cos(this.pitch) : this.forwardSpeed;
    const horizontalSpeed = Math.hypot(horizontalForward, this.sideSpeed);
    const arcRatio = EARTH_RADIUS / (EARTH_RADIUS + Math.max(0, this.altitude));
    this.groundSpeed = horizontalSpeed * arcRatio;
    const travel = this.groundSpeed * dt * flightScale;
    let altitude = Math.min(MAX_ALTITUDE, oldAltitude + this.verticalSpeed * dt * flightScale);

    if (travel > 0) {
      const direction = cinematicFall || crashing ? this.crashHeading : this.heading + Math.atan2(this.sideSpeed, horizontalForward);
      let destination = project(this.lat, this.lon, direction, travel);
      const wall = traceBuildings?.(
        { lat: this.lat, lon: this.lon, altitude: oldAltitude },
        { lat: destination.lat, lon: destination.lon, altitude },
      );
      if (wall && Number.isFinite(wall.fraction) && wall.fraction >= 0 && wall.fraction <= 1) {
        const fraction = Math.max(0, wall.fraction - 0.45 / travel);
        destination = project(this.lat, this.lon, direction, travel * fraction);
        if (cinematicFall || crashing) {
          this.forwardSpeed = 0;
          this.groundSpeed = 0;
          this.dropDrift = 0;
        } else {
          altitude = oldAltitude + (altitude - oldAltitude) * fraction;
          this.#stop();
        }
        if (!crashing) this.#recordImpact(horizontalSpeed, 'wall');
      }
      this.lat = destination.lat;
      this.lon = destination.lon;
      this.heading = headingAngle(this.heading + destination.bearing - direction);
      if (cinematicFall || crashing) this.crashHeading = headingAngle(destination.bearing);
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
        if (crashing) {
          this.altitude = this.ground;
          this.verticalSpeed = this.verticalSpeed < -1.9 ? -this.verticalSpeed * 0.24 : 0;
        } else {
          const rise = Math.max(0, this.ground - oldGround);
          const slope = travel > 0.01 ? rise / Math.hypot(rise, travel) : 0;
          // The normal velocity drives the impact. A shallow flying touchdown can also scrape at speed.
          const traction = this.mode === 'flight' ? Math.max(slope, 0.07) : slope;
          this.#land(Math.hypot(Math.max(0, -this.verticalSpeed), horizontalSpeed * traction), cinematicFall);
        }
      }
    }

    if (crashing && this.crashProgress >= 1) {
      if (this.altitude <= this.ground + GROUND_EPSILON) {
        this.mode = 'ground';
        this.altitude = this.ground;
        this.#stop();
      } else {
        this.mode = 'jump';
      }
    }

    const air = airAtAltitude(this.altitude);
    this.airDensity = air.density;
    this.speed = Math.hypot(this.groundSpeed / arcRatio, this.verticalSpeed);
    this.acceleration += (clamp((this.speed - oldSpeed) / dt, -190, 190) - this.acceleration) * (1 - Math.exp(-dt * 7));
    this.mach = this.speed / air.speedOfSound;
    if (this.mode === 'flight' && oldMach < 1 && this.mach >= 1 && air.density >= 0.015) {
      this.boom = 1;
      this.boomCount += 1;
    }
  }

  #controlDrop(dt, cinematicFall) {
    const thinAir = 1 - Math.exp(-Math.max(0, this.altitude) / 8500);
    if (cinematicFall) {
      const terminal = 134 + 37 * thinAir;
      this.verticalSpeed -= GRAVITY * (1 - (this.verticalSpeed / terminal) ** 2) * dt;
      this.forwardSpeed = -this.verticalSpeed * this.dropDrift;
    } else {
      const terminal = 90 + 45 * thinAir;
      this.verticalSpeed = Math.max(-terminal, this.verticalSpeed - GRAVITY * dt * 1.55);
      if (this.softDrop) {
        const clearance = Math.max(0, this.altitude - this.ground);
        this.verticalSpeed = Math.max(this.verticalSpeed, -Math.sqrt(28 + 36 * clearance));
      }
    }
  }

  #controlCrash(dt) {
    this.crashProgress = Math.min(1, this.crashProgress + dt / CRASH_DURATION);
    const airborne = this.altitude > this.ground + GROUND_EPSILON || this.verticalSpeed > 0;
    this.forwardSpeed = approach(this.forwardSpeed, 0, (airborne ? 5.5 : 19) * dt);
    if (airborne) this.verticalSpeed -= GRAVITY * dt;
  }

  #controlGround(dt, run, forward, strafe, jumpPressed) {
    const maxSpeed = run ? 8.6 : 3.2;
    const normalization = Math.max(1, Math.hypot(forward, strafe));
    this.forwardSpeed = approach(this.forwardSpeed, forward * maxSpeed / normalization, 24 * dt);
    this.sideSpeed = approach(this.sideSpeed, strafe * maxSpeed / normalization, 24 * dt);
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
    this.forwardSpeed = Math.max(15, this.forwardSpeed);
    this.verticalSpeed = Math.max(14, this.verticalSpeed);
    this.pitch = Math.max(this.pitch, 8 * RAD);
    this.launchGrace = 0.48;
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

  #stop() {
    this.forwardSpeed = 0;
    this.sideSpeed = 0;
    this.verticalSpeed = 0;
    this.groundSpeed = 0;
    this.boosting = false;
    this.launchGrace = 0;
  }

  #recordImpact(speed, kind) {
    const threshold = kind === 'wall' ? 3.5 : 7;
    if (speed <= threshold) return;
    const force = clamp((speed - threshold) / 32, 0, 1);
    const severe = clamp((speed - threshold) / 380, 0, 1);
    this.impact = Math.max(this.impact, force);
    this.impactPause = Math.max(this.impactPause, 0.1 + 0.24 * force);
    this.impactKind = kind;
    this.impactSpeed = speed;
    this.impactCount += 1;
    this.wear = clamp(this.wear + force * 0.23 + severe * 0.2, 0, 1);
  }

  #land(impactSpeed, cinematicFall) {
    const rebound = clamp(-this.verticalSpeed * 0.029, 0, 5.2);
    const slide = clamp(this.forwardSpeed * 0.46, 0, 9);
    this.altitude = this.ground;
    this.hasLanded = true;
    this.#stop();
    this.#recordImpact(impactSpeed, 'landing');
    this.mode = cinematicFall ? 'crash' : 'ground';
    if (cinematicFall) {
      this.crashStrength = clamp((impactSpeed - 7) / 105, 0, 1);
      this.verticalSpeed = rebound;
      this.forwardSpeed = slide;
    }
  }
}
