/** How high one storey of a home is, by the height of its wall. No wall of a single storey is 4.25 m high, whatever a laser scan is off by. */
export const storeyOf = top => top >= 4.25 && top < 4.72 ? top / 2 : Math.max(2.4, top / Math.max(1, Math.floor(top / 2.55 + .15)))
