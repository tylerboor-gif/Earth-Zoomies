// What the game knows about the machine in the player's hand. On a Mac all of this is false and nothing changes.
const matches = query => globalThis.matchMedia?.(query).matches ?? false

/** The iPhone app around the game: { platform, memory in GB, closures: how often iOS shut the game since it was opened }. */
export const shell = globalThis.EarthZoomiesApp

/** Played with thumbs, in the app or in a phone's own browser. */
export const byTouch = Boolean(shell) || matches('(pointer: coarse)') && !matches('(any-pointer: fine)')

/** iOS shuts a page that takes too much memory. After that the game opens again with the plainest picture. */
export const strained = (shell?.closures ?? 0) > 0

/** Cells across each square of ground built on the spot. Half as many take a quarter of the memory. */
export const GROUND_CELLS = byTouch ? 1024 : undefined
