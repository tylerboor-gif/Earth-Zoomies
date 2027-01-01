// How wide streets are between their curbs, in metres, by their class on the map, which has no widths of its own.
const USUAL = { motorway: 17, trunk: 14, primary: 11, secondary: 9, tertiary: 8, minor: 6, service: 4, track: 3 }
// Measured across thousands of spots in aerial photos: about 7.6 m with the gutters in Arkansas, Kentucky and North Carolina, and 9 in Arizona,
// where towns were laid out with more room.
const AMERICA = { ...USUAL, secondary: 10, tertiary: 9, minor: 7 }, WEST = { ...AMERICA, secondary: 11, tertiary: 9.6, minor: 8.4 }

export const roadWidths = (lat, lon) => lon > -170 && lon < -50 && lat > 14 ? lon < -100 && lat < 49 ? WEST : AMERICA : USUAL
