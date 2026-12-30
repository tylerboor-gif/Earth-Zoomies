import '@fontsource/barlow-condensed/latin-700.css'
import '@fontsource-variable/dm-sans'
import 'cesium/Build/Cesium/Widgets/widgets.css'
import './style.css'
import { EarthWorld } from './world.js'
import { AvatarEffects } from './avatar.js'
import { Flight, bearingBetween, distanceBetween, MAX_ALTITUDE } from './flight.js'
import { FrameRate } from './frame-rate.js'
import { PerformanceLog, describeMachine, saveText } from './performance-log.js'
import { PLACES, loadLocalPlaces, searchLocalPlaces, searchPlaces } from './places.js'
import { DROP_HEIGHT, DropClouds, dropView } from './drop-visuals.js'
import { BABYLON } from './wonders/babylon-layout.js'
import { RHODES } from './wonders/rhodes-layout.js'
import { GIZA } from './wonders/giza-layout.js'
import { PHAROS } from './wonders/pharos-layout.js'
import { OLYMPIA } from './wonders/olympia-layout.js'
import { MAUSOLEUM } from './wonders/mausoleum-layout.js'
import { ARTEMIS } from './wonders/artemis-layout.js'
import { KEY_PATTERN, openKeyStore } from './google-key.js'
import { needsReload } from './google-scenery.js'
import { byTouch, shell, strained } from './phone/device.js'
import { keychain, tellApp } from './phone/app.js'

globalThis.CESIUM_BASE_URL = new URL('./cesium/', document.baseURI).href

// Tier 1 Google Maps Platform quota defense (Demo Key)
globalThis.gm_authFailure = () => {
  window.dispatchEvent(new CustomEvent('gmp-auth-failure'))
}
const origConsoleError = console.error
console.error = (...args) => {
  origConsoleError.apply(console, args)
  const msg = args.map(item => String(item)).join(' ')
  if (msg.includes('OverQuotaMapError') || msg.includes('QuotaExceededError')) {
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'))
  }
}

const byId = id => document.getElementById(id)
const quotaBanner = byId('gmp-quota-banner')
window.addEventListener('gmp-quota-exceeded', () => {
  if (quotaBanner) quotaBanner.hidden = false
})
byId('quota-dismiss')?.addEventListener('click', () => {
  if (quotaBanner) quotaBanner.hidden = true
})
const earth = byId('earth')
const play = byId('play')
const capture = byId('capture')
const menu = byId('menu')
const query = byId('query')
const results = byId('results')
const searchStatus = byId('search-status')
const callout = byId('callout')
const preferredMotion = matchMedia('(prefers-reduced-motion: reduce)')
const number = new Intl.NumberFormat('en', { maximumFractionDigits: 0 })

// A phone has its own picture, and the plain one for when that is too much.
const qualities = byTouch ? ['phone', 'low'] : ['low', 'balanced', 'high']
const FLYER_DETAIL = { low: .8, balanced: 1.2, high: 1.65, phone: 1.5 }
const defaults = {
  quality: byTouch ? 'phone' : 'balanced', units: 'imperial', sensitivity: 1, volume: 0.45,
  music: true, 'music-volume': 0.5,
  'ground-over-google': 'off',
  'auto-parachute': true,
  'speed-effects': !preferredMotion.matches,
  'frame-rate': false,
}
const storageKey = 'earth-zoomies-settings-v1'
// The most a player who pressed Play early waits for the first drop to be prepared, in ms.
const LONGEST_WAIT = 20000
const state = {
  screen: 'welcome',
  camera: 'chase',
  openingDrop: false,
  drop: null,
  pendingDrop: false,
  cruiseSpeed: null,
  target: null,
  calloutTime: 0,
  bank: 0,
  lookImpulse: 0,
  levelView: 0,
  cursorFree: false,
  showHUD: true,
  hintTime: 0,
}
const keys = new Set()
const movement = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight',
  'ShiftLeft', 'ShiftRight', 'Space', 'KeyC', 'KeyX'])
const cardinal = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']
const featured = [
  'rockefeller-center', 'golden-gate', 'eiffel-tower', 'tokyo-station',
  'big-ben', 'cloud-gate', 'colosseum', 'grand-canyon', BABYLON.id, RHODES.id, GIZA.id, PHAROS.id, OLYMPIA.id, MAUSOLEUM.id, ARTEMIS.id,
].map(id => PLACES.find(place => place.id === id)).filter(Boolean)
const openingCities = [
  'rockefeller-center', 'golden-gate', 'tokyo-station', 'cloud-gate',
  'eiffel-tower', 'big-ben', 'colosseum', 'sagrada-familia', 'sydney-opera',
].map(id => PLACES.find(place => place.id === id)).filter(Boolean)
// Chosen up front, so it can load behind the title screen.
const openingCity = openingCities[Math.floor(Math.random() * openingCities.length)]
const settings = loadSettings()
const flight = new Flight()
const clouds = new DropClouds(byId('drop-clouds'))
const hostedGoogleKey = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY || import.meta.env.VITE_GOOGLE_MAPS_KEY)?.trim()
// The player's own key, once saved, is used ahead of one built into the game.
let googleKey = hostedGoogleKey
let keyStore

let world
let effects
let touch
let jumpPressed = false
let pilotWarmed = false
let pilotReady = false
// When the player pressed Play before the first drop was ready.
let waitingSince = 0
let sceneryStatus = 'open'
let dragging = false
let lockPending = false
// Browsers refuse the mouse for a moment after Esc. Only one that never gave it falls back to dragging.
let everLocked = false
let dragFallback = !(earth.requestPointerLock || earth.webkitRequestPointerLock)
let searchRequest
let lastTick = 0
let orbitTime = 0
let hudClock = 0
let lastBoom = 0
let lastImpact = 0
let lastChute = 0
let lastMode
let lastCrashPhase
let dropSequence = 0
let effectScreen
let cityCount = 0
let portalFade

function loadSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey)) ?? {}
    return {
      quality: strained ? 'low' : qualities.includes(saved.quality) ? saved.quality : defaults.quality,
      units: ['metric', 'imperial'].includes(saved.units) ? saved.units : defaults.units,
      sensitivity: Number.isFinite(saved.sensitivity) ? Math.min(2, Math.max(.4, saved.sensitivity)) : defaults.sensitivity,
      volume: Number.isFinite(saved.volume) ? Math.min(1, Math.max(0, saved.volume)) : defaults.volume,
      music: typeof saved.music === 'boolean' ? saved.music : defaults.music,
      'music-volume': Number.isFinite(saved['music-volume']) ? Math.min(1, Math.max(0, saved['music-volume'])) : defaults['music-volume'],
      'ground-over-google': ['auto', 'on', 'off'].includes(saved['ground-over-google']) ? saved['ground-over-google'] : defaults['ground-over-google'],
      'auto-parachute': typeof saved['auto-parachute'] === 'boolean' ? saved['auto-parachute'] : defaults['auto-parachute'],
      'speed-effects': typeof saved['speed-effects'] === 'boolean' ? saved['speed-effects'] : defaults['speed-effects'],
      'frame-rate': typeof saved['frame-rate'] === 'boolean' ? saved['frame-rate'] : defaults['frame-rate'],
    }
  } catch {
    return { ...defaults }
  }
}

function showSliderValues() {
  byId('sensitivity-value').textContent = `${settings.sensitivity.toFixed(1)}×`
  byId('volume-value').textContent = settings.volume > 0 ? `${Math.round(settings.volume * 100)}%` : 'Off'
  byId('music-volume-value').textContent = settings['music-volume'] > 0 ? `${Math.round(settings['music-volume'] * 100)}%` : 'Off'
}

const performanceLog = new PerformanceLog()
performanceLog.watch(globalThis.WebGL2RenderingContext?.prototype)
byId('save-log').addEventListener('click', () => {
  const { width, height } = world.pictureState
  const text = performanceLog.text({
    ...describeMachine(world.scene.context._gl), ...shell && { app: `iPhone, ${shell.memory} GB, closed by iOS ${shell.closures} times` }, graphics: `${settings.quality}, drawn at ${width} x ${height}`, google: world.google.active ? 'on' : 'off',
  })
  if (shell) tellApp('share', { name: 'earth-zoomies-performance.txt', text })
  else saveText('earth-zoomies-performance.txt', text)
})

if (byTouch) {
  const { TouchControls, inThumbs, phoneMenus } = await import('./phone/touch.js')
  const key = (code, down) => window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code }))
  touch = new TouchControls({
    parent: byId('game'), surface: earth, key, sensitivity: () => settings.sensitivity,
    look(yaw, pitch) {
      if (state.screen !== 'playing') return
      flight.look(yaw, pitch)
      state.lookImpulse = Math.max(-.24, Math.min(.24, state.lookImpulse + yaw * .6))
    },
    onTap() { if (!state.showHUD) key('KeyH', true) },
  })
  touch.wording = inThumbs
  phoneMenus({
    qualities: [['phone', 'Standard'], ['low', 'Light']],
    recover() { resume(); recoverFlight() },
    hideDisplay() { resume(); key('KeyH', true) },
  })
}

const frameRate = new FrameRate(byId('hud').parentElement)
frameRate.show(settings['frame-rate'])

function updateSettings() {
  showSliderValues()
  frameRate.show(settings['frame-rate'])
  world?.setQuality(settings.quality)
  effects?.setVolume(settings.volume)
  effects?.setMusic(settings.music, settings['music-volume'])
  effects?.setQuality(FLYER_DETAIL[settings.quality], settings.quality)
  effects?.setSuburbFillMode(settings['ground-over-google'])
  try {
    localStorage.setItem(storageKey, JSON.stringify(settings))
  } catch {
    // Settings remain usable for the current session.
  }
}

for (const [id, value] of Object.entries(settings)) {
  const field = byId(id)
  if (field.type === 'checkbox') field.checked = value
  else field.value = value
  field.addEventListener('input', () => {
    settings[id] = field.type === 'checkbox' ? field.checked
      : field.type === 'range' ? field.valueAsNumber
        : field.value
    updateSettings()
    if (state.screen !== 'welcome') updateHUD()
  })
}

showSliderValues()

// The display refreshes eleven times a second, but most of its lines have not changed.
const shownText = new Map()
function setText(id, text) {
  if (shownText.get(id) === text) return
  shownText.set(id, text)
  byId(id).textContent = text
}

function simPosition(place) {
  return { lat: place.latitude, lon: place.longitude }
}

function announce(message, seconds = 3.5) {
  callout.textContent = touch ? touch.wording(message) : message
  callout.hidden = !message
  state.calloutTime = seconds
}

function prepared() {
  return Boolean(world.rehearsal?.done) && (pilotReady || !effects)
}

/** Says how far the first drop has loaded. Whoever presses Play early waits a little, because a fall that still prepares its pictures stops again and again. */
function updatePreparation() {
  const { rehearsal } = world
  const ready = prepared()
  const share = world.rehearsed * .9 + (ready ? .1 : 0)
  if (state.preparation !== share) {
    state.preparation = share
    byId('prep-fill').style.transform = `scaleX(${Math.max(.03, share)})`
    byId('prep').dataset.ready = String(ready && !rehearsal.late)
  }
  const { name } = openingCity
  setText('load-status', sceneryStatus === 'loading' ? 'Connecting to Google Photorealistic 3D…'
    : waitingSince ? `Dropping into ${name} in a moment. Press Play again to go at once.`
    : !ready ? `Preparing your first drop: ${name}.`
      : sceneryStatus === 'active' ? `Google Photorealistic 3D is on. First drop: ${name}.`
        : rehearsal.late ? `You can drop now. Parts of ${name} are still loading and will fill in as you fall.`
          : `The world is ready. First drop: ${name}.`)
}

function showSceneryMessage(message, tone) {
  byId('scenery-status').textContent = message
  byId('scenery-card').dataset.tone = tone
}

function pointerLocked() {
  return (document.pointerLockElement ?? document.webkitPointerLockElement) === earth
}

function updateCapture() {
  capture.hidden = state.screen !== 'playing' || pointerLocked() || !state.showHUD
  const dragToLook = dragFallback && !state.cursorFree
  capture.textContent = dragToLook ? 'Drag to look' : 'Click to look'
  capture.style.pointerEvents = dragToLook ? 'none' : ''
  capture.tabIndex = dragToLook ? -1 : 0
}

function lockLook() {
  state.cursorFree = false
  updateCapture()
  if (pointerLocked() || lockPending || dragFallback) return
  const request = earth.requestPointerLock ?? earth.webkitRequestPointerLock
  const failed = () => {
    lockPending = false
    dragFallback = !everLocked
    updateCapture()
  }
  lockPending = true
  try {
    request.call(earth)?.catch(failed)
  } catch {
    failed()
  }
}

function unlockLook() {
  const exit = document.exitPointerLock ?? document.webkitExitPointerLock
  if (pointerLocked()) exit?.call(document)
}

function toggleLook() {
  if (state.cursorFree) {
    lockLook()
  } else {
    state.cursorFree = true
    dragging = false
    unlockLook()
    updateCapture()
  }
}

function clearMovement() {
  keys.clear()
  dragging = false
  jumpPressed = false
  touch?.release()
}

function setScreen(screen) {
  state.screen = screen
  tellApp('playing', screen === 'playing')
  document.body.dataset.state = screen
  byId('welcome').hidden = screen !== 'welcome'
  updateHUDVisibility()
}

function updateHUDVisibility() {
  byId('hud').hidden = state.screen === 'welcome' || !state.showHUD
  document.body.dataset.hud = state.showHUD ? 'visible' : 'hidden'
  updateCapture()
}

/** The key hints step aside after a while. They come back after a pause, and Esc lists them all. */
function showHints(seconds) {
  state.hintTime = seconds
  byId('input-hint').dataset.shown = String(seconds > 0)
}

function pause() {
  if (state.screen !== 'playing') return
  setScreen('paused')
  effects?.muteAudio()
  clearMovement()
  unlockLook()
  showMenuScreen('pause')
  byId('return-globe').hidden = !world.realm
  const near = world.nearWonder(flight)
  const enterBtn = byId('enter-babylon')
  enterBtn.hidden = Boolean(world.realm) || !near
  if (near) {
    enterBtn.innerHTML = near === 'rhodes'
      ? 'Enter Colossus of Rhodes <span class="arrow-icon" aria-hidden="true"></span>'
      : near === 'giza'
        ? 'Enter Great Pyramid of Giza <span class="arrow-icon" aria-hidden="true"></span>'
        : near === 'pharos'
          ? 'Enter Lighthouse of Alexandria <span class="arrow-icon" aria-hidden="true"></span>'
          : near === 'olympia'
            ? 'Enter Statue of Zeus <span class="arrow-icon" aria-hidden="true"></span>'
            : near === 'mausoleum'
              ? 'Enter Mausoleum at Halicarnassus <span class="arrow-icon" aria-hidden="true"></span>'
              : near === 'artemis'
                ? 'Enter Temple of Artemis at Ephesus <span class="arrow-icon" aria-hidden="true"></span>'
              : 'Enter Hanging Gardens <span class="arrow-icon" aria-hidden="true"></span>'
  }
  menu.showModal()
  byId('resume').focus()
}

function resume() {
  if (state.screen !== 'paused') return
  searchRequest?.abort()
  clearMovement()
  menu.close()
  setScreen('playing')
  showHints(12)
  effects?.unlockAudio()
  if (!state.cursorFree) lockLook()
}

function setDestination(place, notify = false) {
  state.target = place
  world?.setTarget(place)
  byId('clear-target').hidden = !place
  byId('target').hidden = !place
  if (place) byId('target-name').textContent = place.name
  if (notify && place) announce(`Destination set · ${place.name}`)
}

async function dropAt(place, opening = false) {
  const sequence = ++dropSequence
  const wonder = place.id === BABYLON.id || place.id === RHODES.id || place.id === GIZA.id || place.id === PHAROS.id || place.id === OLYMPIA.id || place.id === MAUSOLEUM.id || place.id === ARTEMIS.id
  if (!opening) performanceLog.event(wonder ? 'into a wonder' : 'later drop')
  world.leaveWonder()
  const lat = place.spawnLatitude
  const lon = place.spawnLongitude
  state.openingDrop = opening || state.openingDrop
  state.pendingDrop = true
  state.cruiseSpeed = null
  state.bank = 0
  state.lookImpulse = 0
  lastMode = null
  state.camera = wonder ? 'chase' : 'first'
  const destination = simPosition(place)
  const heading = distanceBetween({ lat, lon }, destination) > 40
    ? bearingBetween({ lat, lon }, destination)
    : Math.random() * Math.PI * 2

  if (wonder) {
    state.drop = null
    announce(`Opening · ${place.name}`, 8)
    await world.readyWonder(place.id, () => sequence === dropSequence)
    if (sequence !== dropSequence) return
    const crossing = world.enterWonderDirect(place.id, flight)
    state.pendingDrop = false
    announceWonderCrossing(crossing)
    updateHUD()
    return
  }

  const startDrop = (ground, clearBuilding = false) => {
    const origin = clearBuilding ? world.clearDropPosition(lat, lon, ground) : { lat, lon }
    state.drop = { lat: origin.lat, lon: origin.lon, ground, elapsed: 0, name: place.name, revealed: false }
    flight.drop({ ...origin, ground, altitude: ground + DROP_HEIGHT, heading, cinematic: true, maxDropDrift: 38 })
    flight.pitch = -.79
    world.resetFollowCamera()
  }

  startDrop(world.getGround(lat, lon) ?? 0)
  announce(`Drop point · ${place.name}`, 4.5)
  updateHUD()
  let timer
  try {
    const sampled = await Promise.race([
      world.prepareDrop(lat, lon),
      new Promise(resolve => { timer = setTimeout(() => resolve(undefined), 3000) }),
    ])
    if (sequence === dropSequence) {
      const ground = Number.isFinite(sampled) ? sampled : world.getGround(lat, lon) ?? flight.ground
      startDrop(ground, true)
    }
  } catch {
    // The camera can continue; rendered terrain will refine the surface height.
  } finally {
    clearTimeout(timer)
    if (sequence === dropSequence) state.pendingDrop = false
  }
}

/** On a slow connection a drop starts before its ground is known. Once it is, keep the full fall. */
function settleDropGround(drop) {
  const real = world.measuredGround(drop.lat, drop.lon)
  if (!Number.isFinite(real)) return
  drop.measured = true
  if (Math.abs(real - drop.ground) < 30 || !flight.correctDropGround(drop.ground, real)) return
  drop.ground = real
  world.resetFollowCamera()
}

function announceWonderCrossing(crossing) {
  const action = typeof crossing === 'string' ? crossing : crossing?.action
  const wonder = typeof crossing === 'object' && crossing?.wonder ? crossing.wonder : 'babylon'
  if (action === 'unavailable') {
    announce(
      wonder === 'rhodes'
        ? 'The Colossus of Rhodes could not load'
        : wonder === 'giza'
          ? 'The Great Pyramid of Giza could not load'
          : wonder === 'pharos'
            ? 'The Lighthouse of Alexandria could not load'
            : wonder === 'olympia'
              ? 'The Statue of Zeus could not load'
              : wonder === 'mausoleum'
                ? 'The Mausoleum at Halicarnassus could not load'
                : wonder === 'artemis'
                  ? 'The Temple of Artemis could not load'
                : 'The Hanging Gardens could not load',
      4,
    )
    return
  }
  state.drop = null
  state.openingDrop = false
  state.cruiseSpeed = null
  lastMode = flight.mode
  if (state.target?.id === BABYLON.id || state.target?.id === RHODES.id || state.target?.id === GIZA.id || state.target?.id === PHAROS.id || state.target?.id === OLYMPIA.id || state.target?.id === MAUSOLEUM.id || state.target?.id === ARTEMIS.id) setDestination(null)
  const message = action === 'entered'
    ? (wonder === 'rhodes'
      ? 'Colossus of Rhodes · Mandraki Harbor · W to fly · X to hover'
      : wonder === 'giza'
        ? 'Great Pyramid of Giza · Ancient Necropolis · W to fly · X to hover'
        : wonder === 'pharos'
          ? 'Lighthouse of Alexandria · Fly in the great door and up through the fire'
          : wonder === 'olympia'
            ? 'Statue of Zeus at Olympia · Fly between the columns and in the great door'
            : wonder === 'mausoleum'
              ? 'Mausoleum at Halicarnassus · Fly in the tomb door, up the shaft and out between the columns'
              : wonder === 'artemis'
                ? 'Temple of Artemis at Ephesus · Skim the water, weave between the columns and find the garden inside'
              : 'Hanging Gardens of Babylon · W to fly · X to hover')
    : (wonder === 'rhodes'
      ? 'Back over Rhodes · Fly through the glowing harbor portal to re-enter'
      : wonder === 'giza'
        ? 'Back over Giza · Fly through the glowing desert portal to re-enter'
        : wonder === 'pharos'
          ? 'Back over Alexandria · Fly through the glowing harbor portal to re-enter'
          : wonder === 'olympia'
            ? 'Back over Olympia · Fly through the glowing portal to re-enter'
            : wonder === 'mausoleum'
              ? 'Back over Bodrum · Fly through the glowing portal to re-enter'
              : wonder === 'artemis'
                ? 'Back over Ephesus · Fly through the glowing portal to re-enter'
              : 'Back above Babylon · Fly through the glowing golden portal to re-enter')
  announce(message, 5.5)
  if (!preferredMotion.matches) {
    portalFade?.cancel()
    portalFade = byId('wonder-transition').animate([{ opacity: .62 }, { opacity: 0 }], { duration: 580, easing: 'ease-out' })
  }
}

function recoverFlight() {
  if (state.openingDrop || state.drop && flight.mode === 'drop') state.camera = 'chase'
  clearMovement()
  dropSequence++
  state.pendingDrop = false
  state.drop = null
  state.openingDrop = false
  state.cruiseSpeed = null
  state.bank = 0
  state.lookImpulse = 0
  flight.recover(world.recoveryPosition(flight.lat, flight.lon, flight.altitude, flight.ground))
  world.resetFollowCamera()
  announce('Recovered to a hover', 3)
}

function showMenuScreen(name) {
  searchRequest?.abort()
  searchRequest = null
  const names = { pause: 'Paused', location: 'Set location', scenery: 'Scenery', controls: 'Controls', settings: 'Settings', credits: 'Credits' }
  byId('menu-title').textContent = names[name]
  menu.dataset.screen = name
  byId('menu-back').hidden = name === 'pause'
  for (const screen of Object.keys(names)) byId(`screen-${screen}`).hidden = screen !== name
  if (name === 'credits') byId('credits-here').innerHTML = byId('cesium-credits').innerHTML
  if (name === 'location') {
    renderLocalResults()
    // On a phone the keyboard would hide the places to choose from.
    if (!byTouch) query.focus()
    if (!world?.google.active) {
      void loadLocalPlaces().then(count => {
        cityCount = count
        if (!byId('screen-location').hidden && menu.open && !searchRequest) renderLocalResults()
      }).catch(() => {})
    }
  } else if (name === 'pause' && menu.open) {
    byId('resume').focus()
  } else if (menu.open) {
    byId('menu-back').focus({ focusVisible: false })
  }
  menu.scrollTop = 0
}

function addAction(label, place, action) {
  const button = document.createElement('button')
  button.type = 'button'
  button.textContent = label
  button.setAttribute('aria-label', `${label} ${place.name}`)
  button.addEventListener('click', action)
  return button
}

function showResults(places) {
  const rows = places.map(place => {
    const row = document.createElement('div')
    row.className = 'result'
    const title = document.createElement('div')
    const name = document.createElement('strong')
    name.textContent = place.name
    const region = document.createElement('small')
    region.textContent = place.region
    title.append(name, region)
    row.append(title,
      addAction('Guide to', place, () => { searchRequest?.abort(); setDestination(place, true); resume() }),
      addAction('Drop in', place, () => { searchRequest?.abort(); setDestination(place); resume(); void dropAt(place) }),
    )
    return row
  })
  results.replaceChildren(...rows)
}

function renderLocalResults() {
  const text = query.value.trim()
  if (world?.google.active) {
    showResults(text ? [] : featured)
    searchStatus.textContent = text ? 'Press Search to ask Google Maps.' : 'Choose a destination or search Google Maps.'
    return
  }
  const matches = text ? searchLocalPlaces(text) : featured
  showResults(matches)
  searchStatus.textContent = text && !matches.length
    ? 'Press Search to look up a place or street address.'
    : text ? '' : cityCount ? `Search ${number.format(cityCount)} places or choose a landmark.` : 'Featured destinations'
}

query.addEventListener('input', () => {
  searchRequest?.abort()
  searchRequest = null
  renderLocalResults()
})
byId('search-form').addEventListener('submit', async event => {
  event.preventDefault()
  if (byTouch) query.blur()
  const text = query.value.trim()
  if (text.length < 2) {
    searchStatus.textContent = 'Enter a city, landmark or street address.'
    return
  }
  searchRequest?.abort()
  const request = new AbortController()
  searchRequest = request
  searchStatus.textContent = 'Searching…'
  const google = world.google.active
  try {
    const places = google
      ? await world.google.search(text, request.signal)
      : await searchPlaces(text, { signal: request.signal, onWait: places => {
        if (request.signal.aborted) return
        showResults(places)
        searchStatus.textContent = places.length
          ? 'Still looking for the house. This is its ZIP code area for now.' : 'Still looking for the house…'
      } })
    if (request.signal.aborted) return
    showResults(places)
    // A house number that no list has still has a street.
    const near = places.length > 0 && !google && places.every(place => place.closest)
    searchStatus.textContent = near && places.some(place => place.unsure)
      ? 'The address list is slow to answer, so the house may still be there. Press Search to look again.'
      : near
      ? 'That house number isn’t on the map yet. These are the closest matches. Look for the house as you fall.'
      : places.length ? '' : 'No matches. Try the street, city, state and ZIP code, or just the street and city.'
  } catch {
    if (!request.signal.aborted) searchStatus.textContent = google
      ? 'Google Places search is unavailable right now. Try a featured landmark or switch to open scenery.'
      : 'The address search isn’t answering. Check the internet connection and press Search again. Cities and landmarks still work.'
  }
})

function updateScenery(status, message) {
  const active = status === 'active'
  const loading = status === 'loading'
  document.body.dataset.scenery = active ? 'google' : 'open'
  document.body.dataset.googleEngine = active ? (world?.google?.engine ?? '') : ''
  sceneryStatus = status
  showSceneryMessage(message, status)
  const connectButton = byId('google-connect')
  if (connectButton) {
    connectButton.hidden = active || !googleKey
    connectButton.disabled = loading
  }
  byId('google-disconnect').hidden = !loading && !active
  byId('open-search-credit').hidden = active
  byId('google-search-credit').hidden = !active
  byId('collision-credits').hidden = !active
  const loadNote = byId('load-note')
  loadNote.hidden = status !== 'error'
  loadNote.textContent = status === 'error' ? message : ''
  searchRequest?.abort()
  searchRequest = null
  if (state.target && (active ? state.target.source !== 'catalog' : state.target.source === 'google')) setDestination(null)
  if (menu.open && !byId('screen-location').hidden) renderLocalResults()
  if (state.screen !== 'welcome') updateHUD()
}

byId('google-connect')?.addEventListener('click', () => {
  if (googleKey) connectGoogle()
})
byId('google-disconnect')?.addEventListener('click', () => world.google.disconnect())

function connectGoogle() {
  // Google's map library cannot swap keys, so start the page again with the new one.
  if (needsReload(googleKey)) location.reload()
  else void world.google.connect(googleKey)
}

function showKeyState() {
  const saved = Boolean(keyStore?.load())
  const where = shell ? 'in this phone’s keychain' : keyStore?.inApp ? 'on this Mac, outside the game' : 'in this browser'
  byId('google-key-note').textContent = saved
    ? `A key is saved ${where}. Paste another to replace it.`
    : `Paste it once. It is saved ${keyStore ? where : byTouch ? 'on this phone' : 'on this computer'}.`
  byId('google-key-remove').hidden = !saved
  byId('ground-over-google-row').hidden = !googleKey
}

byId('google-key-form').addEventListener('submit', async event => {
  event.preventDefault()
  const field = byId('google-key')
  const key = field.value.trim()
  if (!keyStore) return
  if (!KEY_PATTERN.test(key)) {
    showSceneryMessage('That does not look like a Google Maps key. Copy the whole key and paste it again.', 'error')
    return
  }
  try {
    await keyStore.save(key)
  } catch {
    showSceneryMessage('The key could not be saved. Quit Earth Zoomies, open it again and retry.', 'error')
    return
  }
  field.value = ''
  googleKey = key
  showKeyState()
  connectGoogle()
})

byId('google-key-remove').addEventListener('click', async () => {
  try {
    await keyStore.remove()
  } catch {
    showSceneryMessage('The key could not be removed. Quit Earth Zoomies, open it again and retry.', 'error')
    return
  }
  byId('google-key').value = ''
  googleKey = hostedGoogleKey
  world.google.disconnect()
  updateScenery('open', 'Key removed. Open scenery is active.')
  showKeyState()
})

play.addEventListener('click', () => {
  if (!world || state.screen !== 'welcome') return
  if (!waitingSince && !prepared()) {
    waitingSince = performance.now()
    world.hurryRehearsal()
    updatePreparation()
    effects?.unlockAudio()
    // Browsers only hand over the mouse right after a click.
    lockLook()
    return
  }
  launch()
})

function launch() {
  performanceLog.event(prepared() ? 'first drop' : 'first drop, before everything was ready')
  waitingSince = 0
  setScreen('playing')
  showHints(60)
  effects?.unlockAudio()
  lockLook()
  void dropAt(openingCity, true)
}
byId('pause').addEventListener('click', pause)
byId('resume').addEventListener('click', resume)
byId('return-globe').addEventListener('click', () => {
  if (!world.realm) return
  const exited = world.leaveWonder(flight, { hover: true })
  announceWonderCrossing({ action: 'left', wonder: exited })
  resume()
})
byId('enter-babylon').addEventListener('click', async () => {
  if (world.realm) return
  const near = world.nearWonder(flight)
  if (!near) return
  // A drop that still waits for its ground must not start inside the wonder.
  const sequence = ++dropSequence
  state.pendingDrop = true
  state.drop = null
  resume()
  await world.readyWonder(near, () => sequence === dropSequence)
  if (sequence !== dropSequence) return
  const crossing = world.enterWonderDirect(near, flight)
  state.pendingDrop = false
  announceWonderCrossing(crossing)
})
byId('menu-close').addEventListener('click', resume)
byId('clear-target').addEventListener('click', () => setDestination(null))
capture.addEventListener('click', lockLook)
document.querySelectorAll('[data-screen]').forEach(button => {
  button.addEventListener('click', () => showMenuScreen(button.dataset.screen))
})
menu.addEventListener('cancel', event => { event.preventDefault(); resume() })
// Pressed twice in a row, Esc closes the menu without asking first.
menu.addEventListener('close', () => { if (!menu.open) resume() })

for (const type of ['pointerlockchange', 'webkitpointerlockchange']) {
  document.addEventListener(type, () => {
    lockPending = false
    if (pointerLocked()) everLocked = true
    if (pointerLocked() && (state.cursorFree || state.screen !== 'playing' && !waitingSince)) unlockLook()
    if (!pointerLocked() && state.screen === 'playing' && !state.cursorFree) pause()
    updateCapture()
  })
}
for (const type of ['pointerlockerror', 'webkitpointerlockerror']) {
  document.addEventListener(type, () => {
    lockPending = false
    dragFallback = !everLocked
    updateCapture()
  })
}
earth.addEventListener('pointerdown', event => {
  if (state.screen !== 'playing' || state.cursorFree || event.button !== 0) return
  if (dragFallback) dragging = true
  else lockLook()
})
window.addEventListener('pointerup', () => { dragging = false })
document.addEventListener('mousemove', event => {
  if (state.screen !== 'playing' || state.cursorFree || (!pointerLocked() && !dragging)) return
  const scale = settings.sensitivity * .0023
  flight.look(event.movementX * scale, -event.movementY * scale)
  state.lookImpulse = Math.max(-.24, Math.min(.24, state.lookImpulse + event.movementX * .003))
})
window.addEventListener('blur', clearMovement)
document.addEventListener('visibilitychange', () => {
  if (document.hidden) pause()
  effects?.restMusic(document.hidden)
})

window.addEventListener('keydown', event => {
  if (state.screen === 'welcome' && event.code === 'Enter' && !event.repeat && event.target === document.body) {
    event.preventDefault()
    play.click()
    return
  }
  if (state.screen !== 'playing') {
    if (state.screen === 'paused' && event.code === 'KeyP' && !event.repeat
      && !['INPUT', 'SELECT'].includes(document.activeElement?.tagName)) resume()
    return
  }
  if (event.code === 'Escape' || event.code === 'KeyP') {
    event.preventDefault()
    if (!event.repeat) pause()
    return
  }
  if (event.code === 'KeyM' && event.shiftKey && !event.repeat) {
    event.preventDefault()
    toggleLook()
    return
  }
  if (event.code === 'KeyH' && !event.repeat) {
    state.showHUD = !state.showHUD
    updateHUDVisibility()
    return
  }
  if (event.code === 'KeyR' && !event.repeat) {
    recoverFlight()
    return
  }
  if (event.code === 'KeyV' && !event.repeat) {
    state.camera = state.camera === 'chase' ? 'first' : 'chase'
    state.openingDrop = false
    world.resetFollowCamera()
  }
  if (event.code === 'KeyG' && !event.repeat) {
    // What opens is told in the game loop, which also sees it open by itself.
    if (flight.toggleParachute() === 'cut') {
      state.cruiseSpeed = null
      state.camera = 'chase'
      tellApp('tap', 'light')
      announce('Parachute cut · G to open it again · Ride it down for a superhero landing', 3.6)
    }
    return
  }
  if (event.code === 'KeyB' && !event.repeat) {
    const order = ['off', 'auto', 'on']
    const next = order[(order.indexOf(settings['ground-over-google']) + 1) % order.length]
    settings['ground-over-google'] = next
    const field = byId('ground-over-google')
    if (field) field.value = next
    updateSettings()
    const labels = {
      auto: 'Our ground over Google · Low altitude',
      on: 'Our ground over Google · Extended altitude',
      off: 'Our ground over Google · Off',
    }
    announce(labels[next], 2.6)
    updateHUD()
    return
  }
  if (event.code === 'KeyF' && !event.repeat && flight.mode === 'flight') {
    state.cruiseSpeed = state.cruiseSpeed === null && flight.forwardSpeed > 0 ? flight.forwardSpeed : null
    announce(state.cruiseSpeed === null ? 'Cruise hold off' : 'Cruise speed held', 2)
  }
  if (!movement.has(event.code)) return
  event.preventDefault()
  if (event.code === 'Space' && !keys.has('Space')) jumpPressed = true
  keys.add(event.code)
})
window.addEventListener('keyup', event => { keys.delete(event.code) })

function pressed(...codes) {
  return codes.some(code => keys.has(code))
}

function direction(heading) {
  const degree = (Math.round(heading * 180 / Math.PI) + 360) % 360
  return { number: String(degree).padStart(3, '0'), name: cardinal[Math.round(degree / 45) % 8] }
}

function coordinate(value, positive, negative) {
  return `${Math.abs(value).toFixed(4)}° ${value >= 0 ? positive : negative}`
}

function timeLabel(seconds) {
  if (!Number.isFinite(seconds)) return '—'
  if (seconds < 60) return `${Math.ceil(seconds)}s`
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ${String(Math.floor(seconds % 60)).padStart(2, '0')}s`
  return `${Math.floor(seconds / 3600)}h ${Math.floor(seconds % 3600 / 60)}m`
}

function updateHUD() {
  const imperial = settings.units === 'imperial'
  const height = Math.max(0, flight.altitude - flight.ground)
  const shownAltitude = height * (imperial ? 3.28084 : 1)
  const heading = direction(flight.heading)
  setText('heading', `${heading.number}° ${heading.name}`)
  setText('bearing-left', `${direction(flight.heading - Math.PI / 6).number}°`)
  setText('bearing-right', `${direction(flight.heading + Math.PI / 6).number}°`)
  setText('speed', number.format(flight.speed * (imperial ? 2.236936 : 3.6)))
  setText('speed-unit', imperial ? ' MPH' : ' KM/H')
  setText('altitude', number.format(shownAltitude))
  setText('altitude-unit', imperial ? ' FT' : ' M')
  const scale = flight.travelTimeScale
  const travel = scale > 1.05 ? ` · ${Number(scale.toFixed(1))}× travel` : ''
  setText('mach', `Mach ${flight.mach.toFixed(2)}${travel}`)
  const crashLabel = flight.impactKind === 'water' ? (flight.submerged > 0 ? 'Underwater' : 'Skipping')
    : flight.crashStyle === 'recoil' ? 'Knocked back'
    : flight.crashPhase === 'recovering' ? 'Rising' : 'Superhero landing'
  const labels = { drop: 'Free fall', chute: 'Parachute', crash: crashLabel, ground: 'On foot', jump: 'Jumping', flight: 'In flight' }
  const mode = flight.mode === 'flight' && flight.altitude >= MAX_ALTITUDE - 2 ? 'Flight ceiling' : flight.mode === 'flight' && flight.mach >= 3.2
    ? 'Hypersonic'
    : flight.mode === 'flight' && flight.mach >= 1
      ? 'Supersonic'
      : flight.mode === 'flight' && flight.overWater && flight.speed < 12 && flight.altitude - flight.ground < 4
        ? 'Hovering'
        : labels[flight.mode]
  setText('flight-mode', mode)
  touch?.show(flight, state.cruiseSpeed !== null)
  const view = state.camera === 'first' ? 'First person' : 'Chase camera'
  setText('camera-mode', state.cruiseSpeed === null ? view : `${view} · Cruise hold`)
  setText('position', `${coordinate(flight.lat, 'N', 'S')}  ·  ${coordinate(flight.lon, 'E', 'W')}`)
  setText('suit-wear', `Suit wear ${number.format(flight.wear * 100)}%`)
  const districtText = effects?.suburbFillActive && world?.google?.active && !world?.realm
    ? 'Google Maps · Photorealistic 3D + Ground World'
    : world?.photoDistrict ?? ''
  byId('photo-district').hidden = !districtText
  setText('photo-district', districtText)
  if (state.target) {
    const target = simPosition(state.target)
    const distance = distanceBetween(flight, target)
    const headingToTarget = direction(bearingBetween(flight, target))
    const units = imperial ? 'mi' : 'km'
    const displayedDistance = distance / (imperial ? 1609.344 : 1000)
    const range = displayedDistance < .1 ? (imperial ? `${number.format(distance * 3.28084)} ft` : `${number.format(distance)} m`)
      : `${displayedDistance < 10 ? displayedDistance.toFixed(1) : number.format(displayedDistance)} ${units}`
    setText('target-data', distance < 25 ? 'Destination reached'
      : `${range} · ${headingToTarget.number}° ${headingToTarget.name} · Direct ETA ${timeLabel(flight.etaTo(target))}`)
  }
}

function animate(now) {
  if (!world) return
  // A long stall slows time for a moment instead of throwing him across the map.
  const gap = (now - (lastTick || now)) / 1000, dt = Math.min(.1, Math.max(0, gap))
  lastTick = now
  requestAnimationFrame(animate)
  if (state.screen === 'welcome') {
    // What is prepared here is nobody's wait.
    performanceLog.frame(0)
    if (!preferredMotion.matches) orbitTime += dt
    world.rehearse(openingCity)
    // The flyer can get ready while the first city is still on its way.
    if (!pilotWarmed && (world.rehearsal?.done || world.rehearsal?.placed && effects?.pilot.ready)) {
      pilotWarmed = true
      clouds.warmUp(world.scene.camera, settings.quality)
      void effects?.warmUp().catch(() => {}).then(() => { pilotReady = true })
    }
    updatePreparation()
    world.orbit(orbitTime)
    if (waitingSince && (prepared() || performance.now() - waitingSince > LONGEST_WAIT)) launch()
    return
  }

  const playing = state.screen === 'playing', started = performance.now()
  performanceLog.frame(playing ? gap * 1000 : 0, {
    mode: world.realm ? 'wonder' : flight.mode, height: Math.round((flight.altitude - flight.ground) / 10) * 10, step: world.pictureState.step ?? settings.quality, draws: world.drawCount,
  })
  if (playing && !state.pendingDrop) world.tuneResolution(dt, flight.altitude - flight.ground)
  // A gap of seconds is a pause or a hidden window, and no frame.
  if (playing && gap < 3) frameRate.frame(gap, world.pictureState)
  const firstPerson = state.camera === 'first'
  if (playing) touch?.frame(dt)
  const running = pressed('ShiftLeft', 'ShiftRight') || Boolean(touch?.running)
  const forwardInput = Number(pressed('KeyW', 'ArrowUp')) - Number(pressed('KeyS', 'ArrowDown')) || (touch?.forward ?? 0)
  const strafeInput = Number(pressed('KeyD', 'ArrowRight')) - Number(pressed('KeyA', 'ArrowLeft')) || (touch?.strafe ?? 0)
  const drop = state.drop
  const motion = settings['speed-effects']
  let impact = 0
  if (playing && !state.pendingDrop) {
    if ((flight.mode === 'drop' || flight.mode === 'chute') && drop) {
      drop.elapsed += dt
      if (!drop.measured) settleDropGround(drop)
    }
    const brake = pressed('KeyX')
    if (brake || forwardInput < 0 || touch?.running) state.cruiseSpeed = null
    const previous = world.realm || world.nearWonder(flight) ? { lat: flight.lat, lon: flight.lon, altitude: flight.altitude } : undefined
    flight.step(dt, {
      forward: state.cruiseSpeed === null ? forwardInput : 0, strafe: strafeInput, run: running,
      brake, jump: pressed('Space'), jumpPressed, ascend: pressed('Space'), descend: pressed('KeyC'),
      cruiseSpeed: state.cruiseSpeed,
      autoChute: settings['auto-parachute'],
      isWater: overWater,
    }, sampleLandingSurface, traceBuildings, resolveBuildingInterior)
    const crossing = world.advanceWonder(previous, flight)
    jumpPressed = false
    state.lookImpulse *= Math.exp(-dt * 5)
    const headingError = flight.heading - (flight.travelHeading ?? flight.heading)
    const turn = Math.atan2(Math.sin(headingError), Math.cos(headingError))
    // Lean with the turn itself, so the horizon tips as soon as he starts to carve.
    const bank = flight.mode === 'flight' ? turn * .34 + flight.turnRate * (.12 + .26 * Math.min(1, flight.speed / 160)) + strafeInput * .10
      : strafeInput * .10
    const bankTarget = Math.max(-.68, Math.min(.68, bank + state.lookImpulse))
    state.bank += (bankTarget - state.bank) * (1 - Math.exp(-dt * 6))
    // Lift the view off the ground however the fall ends, even rolling off a roof.
    if ((lastMode === 'crash' && flight.mode !== 'crash') || ((lastMode === 'drop' || lastMode === 'chute') && flight.mode === 'ground')) {
      flight.pitch = -.09
    }
    if (lastChute !== flight.chuteCount) {
      state.cruiseSpeed = null
      state.levelView = 2.2
      // From the opening fall, seen through his own eyes, the view moves out to show the canopy.
      if (state.openingDrop) state.camera = 'chase'
      state.openingDrop = false
      tellApp('tap', 'light')
      announce('Parachute open · Steer to your spot · G to cut it · Space to fly', 5)
    }
    // He was looking straight down. The view comes up until the canopy and the ground are both in it.
    if (flight.mode !== 'chute') state.levelView = 0
    else if (state.levelView > 0) {
      state.levelView -= dt
      flight.pitch += (-.36 - flight.pitch) * (1 - Math.exp(-dt * 2.6))
    }
    if (flight.mode === 'ground' && lastMode !== 'ground') {
      state.cruiseSpeed = null
      if (state.openingDrop) {
        state.openingDrop = false
        state.camera = 'chase'
      }
      if (lastMode === 'drop' || lastMode === 'crash' || lastMode === 'chute') {
        announce('W + Shift + Space to launch · G in the air for your parachute', 6)
      }
    }
    if (flight.mode === 'crash' && lastMode !== 'crash') {
      state.camera = 'chase'
      state.openingDrop = false
      state.cruiseSpeed = null
    }
    if ((flight.mode === 'drop' || flight.mode === 'chute') && drop && !drop.revealed && flight.altitude - drop.ground < 695) {
      drop.revealed = true
      announce(drop.name, 2.5)
    }
    if (flight.mode === 'flight' && lastMode !== 'flight' && lastMode !== 'crash'
      && state.target?.id !== BABYLON.id && state.target?.id !== RHODES.id && state.target?.id !== GIZA.id && state.target?.id !== PHAROS.id && state.target?.id !== OLYMPIA.id && state.target?.id !== MAUSOLEUM.id && state.target?.id !== ARTEMIS.id) {
      announce('Hold Shift + W to build speed · X to hover · G for your parachute', 4)
    }
    if (lastBoom !== flight.boomCount) {
      tellApp('tap', 'heavy')
      announce(flight.boomTier >= 2 ? 'Mach 3.2 · Hypersonic' : 'Mach 1 · Sound barrier crossed', 2.4)
    }
    if (lastImpact !== flight.impactCount) {
      impact = flight.impact
      tellApp('tap', flight.mode === 'crash' ? 'heavy' : 'light')
      const imperial = settings.units === 'imperial'
      const speed = number.format(flight.impactSpeed * (imperial ? 2.236936 : 3.6))
      const unit = imperial ? 'mph' : 'km/h'
      if (flight.mode === 'crash' && flight.crashStyle === 'hero') {
        announce(`Superhero landing · ${speed} ${unit}`, 2.6)
      } else {
        const kind = flight.impactKind === 'water' ? (flight.submerged > 0 ? 'Cannonball' : 'Skipping stone') : flight.impactKind === 'wall' ? 'Into the wall' : 'Hard landing'
        announce(`${kind} · ${speed} ${unit} · Suit wear ${number.format(flight.wear * 100)}%`, 3.2)
      }
    }
    if (flight.crashPhase !== lastCrashPhase && flight.crashPhase === 'stunned' && flight.impactKind === 'water' && flight.waterSkips) {
      announce(`${flight.waterSkips} ${flight.waterSkips === 1 ? 'skip' : 'skips'}, then under`, 2)
    }
    if (crossing) announceWonderCrossing(crossing)
    lastImpact = flight.impactCount
    lastChute = flight.chuteCount
    lastBoom = flight.boomCount
    lastMode = flight.mode
    lastCrashPhase = flight.crashPhase
    if (state.hintTime > 0) {
      state.hintTime -= dt
      if (state.hintTime <= 0) showHints(0)
    }
    if (state.calloutTime > 0) {
      state.calloutTime -= dt
      if (state.calloutTime <= 0) callout.hidden = true
    }
  }

  const falling = (flight.mode === 'drop' || flight.mode === 'chute') && drop
  const view = falling && flight.cinematicDrop ? dropView(drop.elapsed, flight.altitude - drop.ground, motion) : undefined
  if (playing || world.google.active !== world.googleDisplayed) {
    performanceLog.time('world', () => world.follow(flight, { firstPerson: state.camera === 'first', dt, bank: state.bank, speedEffects: motion, dropView: view }))
    if (falling && !world.realm) clouds.draw(world.scene.camera, drop, settings.quality, world.google.elevationOffset(flight.lat, flight.lon))
    else clouds.hide()
  } else {
    world.render()
  }

  // Paused, he needs drawing only once, unless something wiped him.
  if (playing || state.screen !== effectScreen || effects?.stale) {
    performanceLog.time('flyer', () => effects?.update(dt, {
      mode: flight.mode, firstPerson: state.camera === 'first',
      speed: flight.speed, mach: flight.mach, wear: flight.wear,
      impact, acceleration: flight.acceleration, boosting: flight.boosting, braking: flight.braking,
      liftInput: Number(pressed('Space')) - Number(pressed('KeyC')),
      crashProgress: flight.crashProgress, crashStrength: flight.crashStrength,
      crashPhase: flight.crashPhase, crashStyle: flight.crashStyle,
      waterSkips: flight.waterSkips, impactKind: flight.impactKind,
      chute: flight.chute, chuteCount: flight.chuteCount, brakes: flight.brakes, diving: flight.mode === 'drop' && !flight.cinematicDrop,
      dropTurbulence: view?.turbulence ?? 0,
      pitch: flight.pitch, bank: state.bank, altitude: flight.altitude,
      travelPitch: flight.travelPitch, verticalSpeed: flight.verticalSpeed, launchProgress: flight.launchProgress,
      turnRate: flight.turnRate, forwardSpeed: flight.forwardSpeed, sideSpeed: flight.sideSpeed,
      groundSpeed: flight.groundSpeed, heightAboveSurface: Math.max(0, flight.altitude - flight.ground),
      overWater: flight.overWater, submerged: flight.submerged > 0, splash: flight.splash, splashCount: flight.splashCount, scuffCount: flight.scuffCount,
      travelHeading: flight.travelHeading, travelScale: flight.travelTimeScale,
      pilotView: world.pilotView,
      sunShare: world.sunShare(flight),
      worldView: world.worldView, sampleFloor, traceBuildings,
      suburbTiles: world.getSuburbTiles(),
      googleActive: world.google.active,
      inRealm: Boolean(world.realm),
      dusk: world.realmId === 'pharos',
      wonderPortalAltitudes: world.getWonderPortalAltitudes(flight),
      gardenWater: world.gardenWaterLevel(flight), running,
      boom: flight.boom, boomCount: flight.boomCount, boomTier: flight.boomTier,
      paused: !playing, speedEffects: settings['speed-effects'],
    }))
    effectScreen = state.screen
  }
  performanceLog.tally.work = performance.now() - started
  hudClock += dt
  if (hudClock >= .09 || firstPerson !== (state.camera === 'first')) {
    hudClock = 0
    updateHUD()
  }
}

// The flight model asks about the same spot several times a frame.
const waterProbe = { lat: NaN, lon: NaN, clock: -1, level: undefined }
function waterLevel(lat, lon) {
  if (Math.abs(lat - waterProbe.lat) > 4e-6 || Math.abs(lon - waterProbe.lon) > 4e-6 || waterProbe.clock !== lastTick) {
    Object.assign(waterProbe, { lat, lon, clock: lastTick, level: flight.altitude - flight.ground < 400 ? world.waterLevel(lat, lon, flight.altitude) : undefined })
  }
  return waterProbe.level
}

function overWater(lat, lon) {
  return waterLevel(lat, lon) !== undefined
}

function sampleLandingSurface(lat, lon) {
  return waterLevel(lat, lon) ?? sampleFloor(lat, lon, flight.altitude)
}

/** The roof or ground under a place, seen from the given altitude. */
function sampleFloor(lat, lon, from) {
  const terrain = world.getGround(lat, lon)
  const roof = world.getBuildingRoof?.(lat, lon, from)
  return Number.isFinite(roof) ? Math.max(roof, terrain ?? -Infinity) : terrain
}

function traceBuildings(from, to) {
  return world.traceBuildings?.(from, to)
}

function resolveBuildingInterior(position) {
  return world.resolveBuildingInterior(position)
}

let characterProblem
try {
  world = new EarthWorld(earth, { creditContainer: byId('cesium-credits'), onGoogleScenery: updateScenery })
  // Cesium cannot build its globe anew after this, so say so instead of leaving a frozen picture.
  world.scene.canvas.addEventListener('webglcontextlost', event => {
    byId('graphics-lost').hidden = false
    byId('load-note').textContent = 'The graphics chip was reset. Reload the game to go on.'
    byId('load-note').hidden = false
    pause()
    // The app can start over by itself, with the light picture. It gives up when that keeps happening.
    tellApp('graphics-lost', `${event.statusMessage} after ${Math.round(performance.now() / 1000)} s`)
  })
  byId('graphics-reload').addEventListener('click', () => location.reload())
  world.setQuality(settings.quality)
  world.orbit(0)
  try {
    effects = new AvatarEffects(byId('effects'))
    effects.setVolume(settings.volume)
    effects.setMusic(settings.music, settings['music-volume'])
    effects.setQuality(FLYER_DETAIL[settings.quality], settings.quality)
    effects.setSuburbFillMode(settings['ground-over-google'])
  } catch (error) {
    console.warn('Character effects could not start.', error)
    characterProblem = 'The flyer cannot be drawn on this device, but you can still fly.'
  }
  updateScenery('open', 'Open scenery is active.')
  const problem = characterProblem ?? (strained ? `iOS ${shell.graphicsLost ? 'reset the graphics' : 'stopped the game, most likely to save memory'}, so it started again with the light picture.` : undefined)
  if (problem) {
    byId('load-note').textContent = problem
    byId('load-note').hidden = false
  }
  void (shell ? keychain() : openKeyStore()).then(store => {
    keyStore = store
    googleKey = store.load() || hostedGoogleKey
    showKeyState()
    byId('google-connect').hidden = !googleKey
    if (googleKey) connectGoogle()
  })
  play.disabled = false
  requestAnimationFrame(animate)
} catch (error) {
  console.error('The Earth renderer could not start.', error)
  byId('prep').dataset.failed = 'true'
  byId('load-status').textContent = 'The globe needs a browser with WebGL 2 and hardware acceleration.'
}
