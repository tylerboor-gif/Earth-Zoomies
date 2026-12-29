import './phone.css'

// Two thumbs instead of a keyboard and a mouse. The left one moves, the right one looks, and the big button at
// the right corner does what Shift + W does: it speeds up for as long as it is held, and steers when it is dragged.
const STICK = 52 // how far the stick travels, in points
const SPRINT = 1.3 // pushed this much further than that, he runs
const LOOK = .0052 // radians for each point the thumb moves
const TURN = 1.35, TILT = .85 // radians a second with the boost thumb at full stretch
const STRETCH = 74, SLACK = 9

const clamp = (value, low = -1, high = 1) => Math.max(low, Math.min(high, value))

/** The stick as movement, from the thumb's distance to where it came down. run: pushed past the ring. */
export function stickInput(dx, dy) {
  const length = Math.hypot(dx, dy) / STICK
  if (length < .14) return { forward: 0, strafe: 0, run: false }
  const strength = Math.min(1, (length - .14) / .76)
  let strafe = dx / STICK / length, forward = -dy / STICK / length
  // Nobody pushes quite straight. Close to it counts as straight.
  if (Math.abs(strafe) < .2) [strafe, forward] = [0, Math.sign(forward)]
  else if (Math.abs(forward) < .2) [strafe, forward] = [Math.sign(strafe), 0]
  return { forward: forward * strength, strafe: strafe * strength, run: length > SPRINT }
}

/** How fast the boost thumb turns him: nothing near where it came down, then gently more and more. */
export function boostTurn(offset) {
  const pull = clamp((Math.abs(offset) - SLACK) / (STRETCH - SLACK), 0, 1)
  return Math.sign(offset) * pull ** 1.6
}

// Boosting multiplies his speed, so the ring shows doublings, not miles an hour.
export const charge = speed => clamp(Math.log(Math.max(speed, 1) / 40) / Math.log(2120 / 40), 0, 1)

const MARKUP = `
  <div class="stick-zone" data-part="stick"><div class="stick"><i></i></div><span class="thumb-hint">Move</span></div>
  <span class="thumb-hint look-hint">Drag to look</span>
  <div class="thumb-buttons">
    <button type="button" data-tap="KeyG" data-in="air" class="pill limp">Go limp</button>
    <button type="button" data-tap="KeyF" data-in="air" class="pill hold">Hold speed</button>
    <button type="button" data-hold="Space" class="round rise"><b></b><span></span></button>
    <button type="button" data-hold="KeyC" data-in="air" class="round sink"><b></b><span>Down</span></button>
    <button type="button" data-hold="KeyX" data-in="air" class="round brake"><b></b><span>Brake</span></button>
    <button type="button" data-part="fly" data-in="ground" class="round fly"><b></b><span>Fly</span></button>
    <div data-part="boost" class="boost" role="button"><i></i><span></span></div>
  </div>
  <button type="button" data-tap="KeyV" class="lite-button view-button">View</button>`

const CONTROLS = `
  <div class="control-group"><h3 class="label">Fly</h3><dl class="controls-list">
    <div><dt>Boost</dt><dd>Hold the big button</dd></div>
    <div><dt>Steer while you boost</dt><dd>Drag the same thumb</dd></div>
    <div><dt>Fly gently, turn</dt><dd>Left thumb</dd></div>
    <div><dt>Look and aim</dt><dd>Drag the right side</dd></div>
    <div><dt>Stop in the air</dt><dd>Brake</dd></div>
    <div><dt>Keep this speed</dt><dd>Hold speed</dd></div>
    <div><dt>Tumble out of the sky</dt><dd>Go limp</dd></div>
  </dl></div>
  <div class="control-group"><h3 class="label">On foot</h3><dl class="controls-list">
    <div><dt>Walk</dt><dd>Left thumb</dd></div>
    <div><dt>Run</dt><dd>Push past the ring</dd></div>
    <div><dt>Take off</dt><dd>Fly</dd></div>
  </dl></div>
  <div class="control-group"><h3 class="label">View</h3><dl class="controls-list">
    <div><dt>Switch camera</dt><dd>View</dd></div>
    <div><dt>Bring the display back</dt><dd>Tap the screen</dd></div>
  </dl></div>`

// What the game says about keys, said about thumbs.
const WORDS = [
  ['W + Shift + Space to launch · G mid-air to ragdoll', 'Tap Fly to take off'],
  ['Hold Shift + W to build speed · G to ragdoll · X to hover', 'Hold Boost to build speed · Drag it to steer'],
  ['W to fly · X to hover', 'Hold Boost to fly'],
]
export const inThumbs = text => WORDS.reduce((said, [keys, thumbs]) => said.replace(keys, thumbs), text)

export class TouchControls {
  /** look(yaw, pitch) in radians. key(code, down) presses a key of the keyboard game. */
  constructor({ parent, surface, look, key, sensitivity, onTap }) {
    Object.assign(this, { look, key, sensitivity, onTap })
    this.held = new Set()
    document.body.dataset.touch = 'true'
    const root = this.root = document.createElement('div')
    root.className = 'thumbs'
    root.innerHTML = MARKUP
    parent.append(root)
    const part = name => root.querySelector(`[data-part="${name}"]`)
    this.boost = part('boost')
    this.stick = root.querySelector('.stick')
    this.release()

    this.follow(part('stick'), {
      down: ({ x, y }, box) => {
        // The stick comes to the thumb, but never so near an edge that it cannot be pushed all the way.
        this.home = { x: clamp(x, box.left + STICK + 8, box.right - STICK), y: clamp(y, box.top + STICK, box.bottom - STICK - 8) }
        Object.assign(this.stick.style, { left: `${this.home.x - box.left}px`, top: `${this.home.y - box.top}px`, bottom: 'auto' })
        this.stick.dataset.held = 'true'
        this.moveStick(x, y)
      },
      move: ({ x, y }) => this.moveStick(x, y),
      up: () => this.moveStick(),
    })
    this.follow(this.boost, {
      down: ({ x, y }) => {
        this.boostFrom = this.boostAt = { x, y }
        this.boost.dataset.held = 'true'
      },
      move: point => { this.boostAt = point },
      up: () => this.endBoost(),
    })
    let last, moved
    this.follow(surface, {
      down: point => { last = point; moved = 0 },
      move: point => {
        const scale = LOOK * this.sensitivity(), dx = point.x - last.x, dy = point.y - last.y
        last = point
        moved += Math.hypot(dx, dy)
        this.look(dx * scale, -dy * scale)
      },
      up: () => { if (moved < 8) this.onTap() },
    })
    for (const button of root.querySelectorAll('[data-hold]')) {
      const code = button.dataset.hold
      this.follow(button, { down: () => this.press(button, code), up: () => this.lift(button, code) })
    }
    for (const button of root.querySelectorAll('[data-tap]')) button.addEventListener('click', () => { this.key(button.dataset.tap, true); this.key(button.dataset.tap, false) })
    part('fly').addEventListener('click', () => this.takeOff())
    // A long press would otherwise bring up the magnifying glass or a menu.
    for (const type of ['contextmenu', 'selectstart', 'gesturestart']) document.addEventListener(type, event => { if (!event.target.closest?.('input')) event.preventDefault() })
  }

  /** Each part of the screen follows the first finger that comes down on it. */
  follow(element, { down, move, up }) {
    let finger
    const point = event => ({ x: event.clientX, y: event.clientY })
    element.addEventListener('pointerdown', event => {
      if (finger !== undefined || event.pointerType === 'mouse' && event.button) return
      finger = event.pointerId
      element.setPointerCapture?.(finger)
      down(point(event), element.getBoundingClientRect())
    })
    element.addEventListener('pointermove', event => { if (event.pointerId === finger) move?.(point(event)) })
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      element.addEventListener(type, event => {
        if (event.pointerId !== finger) return
        finger = undefined
        up()
      })
    }
  }

  moveStick(x, y) {
    const { home, stick } = this, knob = stick.firstElementChild
    if (x === undefined || !home) {
      this.push = stickInput(0, 0)
      this.home = undefined
      stick.removeAttribute('style')
      delete stick.dataset.held
      knob.removeAttribute('style')
    } else {
      const dx = x - home.x, dy = y - home.y, reach = Math.min(1, STICK * SPRINT / Math.max(1, Math.hypot(dx, dy)))
      this.push = stickInput(dx, dy)
      knob.style.transform = `translate(${dx * reach}px, ${dy * reach}px)`
    }
    stick.dataset.run = String(this.push.run)
  }

  press(button, code) {
    this.held.add(code)
    button.dataset.held = 'true'
    this.key(code, true)
  }

  lift(button, code) {
    this.held.delete(code)
    delete button.dataset.held
    this.key(code, false)
  }

  endBoost() {
    this.boostFrom = undefined
    delete this.boost.dataset.held
    this.boost.style.removeProperty('--x')
    this.boost.style.removeProperty('--y')
  }

  /** The keyboard's running start, in one tap. */
  takeOff() {
    const codes = ['ShiftLeft', 'KeyW', 'Space']
    for (const code of codes) this.key(code, true)
    setTimeout(() => { for (const code of codes) if (!this.held.has(code)) this.key(code, false) }, 160)
  }

  get forward() {
    return this.boostFrom ? 1 : this.push.forward
  }

  get strafe() {
    return this.push.strafe
  }

  /** Shift. Past the ring of the stick only counts on foot, or a firm push would break the sound barrier. */
  get running() {
    return Boolean(this.boostFrom) || this.push.run && this.mode === 'ground'
  }

  /** Once a frame while playing. */
  frame(dt) {
    if (!this.boostFrom) return
    const dx = this.boostAt.x - this.boostFrom.x, dy = this.boostAt.y - this.boostFrom.y, scale = this.sensitivity() * dt
    this.look(boostTurn(dx) * TURN * scale, -boostTurn(dy) * TILT * scale)
    this.boost.style.setProperty('--x', `${clamp(dx, -26, 26)}px`)
    this.boost.style.setProperty('--y', `${clamp(dy, -26, 26)}px`)
  }

  /** Which buttons make sense now, and how far the boost has come. */
  show({ mode, speed }, cruising) {
    const kind = mode === 'flight' ? 'air' : mode === 'ground' || mode === 'jump' ? 'ground' : 'none'
    if (kind !== this.mode) {
      this.mode = this.root.dataset.mode = kind
      // Let go of buttons that are about to vanish under the thumb.
      if (kind === 'none') this.endBoost()
      this.boost.lastElementChild.textContent = kind === 'ground' ? 'Run' : 'Boost'
      this.root.querySelector('.rise span').textContent = kind === 'ground' ? 'Jump' : 'Up'
    }
    this.boost.style.setProperty('--charge', String(kind === 'air' ? Number(charge(speed).toFixed(3)) : 0))
    this.root.querySelector('.hold').dataset.on = String(cruising)
  }

  /** The game was paused or left: no thumb is down any more. */
  release() {
    this.held.clear()
    for (const element of this.root.querySelectorAll('[data-held]')) delete element.dataset.held
    this.endBoost()
    this.moveStick()
  }
}

/** The menus for a phone: thumbs instead of keys, and what only a keyboard could reach. */
export function phoneMenus({ recover, hideDisplay, qualities }) {
  const byId = id => document.getElementById(id)
  byId('screen-controls').innerHTML = CONTROLS
  const label = byId('sensitivity').closest('label')
  label.firstChild.textContent = 'Look sensitivity '
  byId('quality').innerHTML = qualities.map(([value, name]) => `<option value="${value}">${name}</option>`).join('')
  const before = document.querySelector('#screen-pause [data-screen="controls"]')
  for (const [text, action] of [['Stuck? Back to a hover', recover], ['Hide the display', hideDisplay]]) {
    const button = document.createElement('button')
    button.type = 'button'
    button.textContent = text
    button.addEventListener('click', action)
    before.before(button)
  }
  // One line of map credits, and all of them at a tap.
  const credits = byId('credits')
  document.addEventListener('click', event => {
    const inside = credits.contains(event.target)
    if (credits.dataset.open === 'true' ? !inside : inside) credits.dataset.open = String(inside)
  })
  credits.dataset.open = 'false'
  // The keyboard covers half the screen. Menus keep to the part above it.
  const view = globalThis.visualViewport
  const fit = () => document.body.style.setProperty('--seen', `${Math.round(view.height)}px`)
  if (view) {
    fit()
    view.addEventListener('resize', fit)
  }
  document.addEventListener('focusout', () => setTimeout(() => scrollTo(0, 0), 50))
}
