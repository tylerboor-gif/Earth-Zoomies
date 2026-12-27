// Where the sun stands over the real Earth: an hour and a half before sunset, behind the player's left shoulder
// when they face north. Low enough for long shadows and warm walls, and high enough that a street lies in the sun.
// The ground, the streets, the flyer and the sky all take it from here.
export const SUN_AZIMUTH = 248 * Math.PI / 180
export const SUN_ELEVATION = 27 * Math.PI / 180
/** Towards the sun, in metres east, north and up. */
export const SUNWARD = [Math.sin(SUN_AZIMUTH) * Math.cos(SUN_ELEVATION), Math.cos(SUN_AZIMUTH) * Math.cos(SUN_ELEVATION), Math.sin(SUN_ELEVATION)]
