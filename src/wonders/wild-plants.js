import { gizaNoise as noise } from './giza-layout.js'
import { randomFrom } from './masonry.js'

/**
 * Scrub in thickets and woods over open hills: [{ kind, x, y, z, height, tone? }] for createRealTrees.
 * Most of it stands near by, where plants can be told apart. share(x, z): how much of the ground is wild.
 */
export function wildPlants({ seed, tries = 40000, from = 300, reach = 1700, height, share, clear = () => true, woods = ['oak', 'pine'], tall = 'cypress' }) {
  const r = randomFrom(seed), list = []
  for (let i = 0; i < tries; i++) {
    const d = from + r() ** 1.35 * reach, a = r() * 6.283, x = Math.cos(a) * d, z = Math.sin(a) * d, any = r()
    const wood = noise(x / 130 + 5, z / 130) * .7 + noise(x / 38, z / 38 + 6) * .3, thicket = noise(x / 21 + 3, z / 21) * .7 + noise(x / 7, z / 7 + 4) * .3
    if ((wood < .5 && thicket < .46 && any < .9) || share(x, z) < .25 + .5 * r() || !clear(x, z)) continue
    const y = height(x, z); let kind, h
    if (wood > .53 && any < .72) { kind = woods[r() < .35 + .9 * (noise(x / 90 + 9, z / 90) - .5) * 2 ? 1 : 0]; h = 7 + r() * 8 } else if (any < .975) { kind = any < .55 ? 'shrub' : 'sagebrush'; h = 1.2 + r() * 2.4 } else { kind = tall; h = 7 + r() * 6 }
    list.push({ kind, x, y: y - .2, z, height: h, tone: h < 4 ? .9 + r() * .7 : undefined })
  }
  return list
}
