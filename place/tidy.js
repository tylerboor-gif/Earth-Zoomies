/**
 * To be called in the middle of long work: the host throws away what the script has left behind, if it has worked for a while since the last time. By itself the engine lets
 * the heap double first, and a tile of an old city leaves half a gigabyte.
 */
export const tidy = () => { globalThis.host?.tidy?.() }
