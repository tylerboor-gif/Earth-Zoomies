import '@fontsource/barlow-condensed/latin-700.css'
import '@fontsource-variable/dm-sans'
import 'cesium/Build/Cesium/Widgets/widgets.css'
import './style.css'
import { EarthWorld } from './world.js'
import { AvatarEffects } from './avatar.js'
import { Flight, bearingBetween, distanceBetween, MAX_ALTITUDE } from './flight.js'
import { PLACES, loadLocalPlaces, searchLocalPlaces, searchPlaces } from './places.js'
import { DROP_HEIGHT, DropClouds, dropView } from './drop-visuals.js'
import { BABYLON } from './wonders/babylon-layout.js'

globalThis.CESIUM_BASE_URL = new URL('./cesium/', document.baseURI).href

const byId = id => document.getElementById(id)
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

const defaults = {
  quality: 'balanced', units: 'imperial', sensitivity: 1, volume: 0.45,
  'speed-effects': !preferredMotion.matches,
}
const storageKey = 'earth-zoomies-settings-v1'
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
  cursorFree: false,
  showHUD: true,
}
const keys = new Set()
const movement = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight',
  'ShiftLeft', 'ShiftRight', 'Space', 'KeyC', 'KeyX'])
const cardinal = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']
const featured = [BABYLON.id, 'helsinki-cathedral', 'tokyo-station', 'rockefeller-center', 'cloud-gate', 'grand-canyon']
  .map(id => PLACES.find(place => place.id === id))
const openingCities = ['rockefeller-center', 'tokyo-station', 'helsinki-cathedral', 'cloud-gate', 'eiffel-tower', 'big-ben',
  'sagrada-familia', 'burj-khalifa', 'marina-bay', 'sydney-opera']
  .map(id => PLACES.find(place => place.id === id))
const settings = loadSettings()
const flight = new Flight()
const clouds = new DropClouds(byId('drop-clouds'))
const hostedGoogleKey = import.meta.env.VITE_GOOGLE_MAPS_KEY?.trim()

let world
let effects
let jumpPressed = false
let dragging = false
let lockPending = false
let dragFallback = !(earth.requestPointerLock || earth.webkitRequestPointerLock)
let searchRequest
let lastTick = 0
let orbitTime = 0
let hudClock = 0
let lastBoom = 0
let lastImpact = 0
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
      quality: ['low', 'balanced', 'high'].includes(saved.quality) ? saved.quality : defaults.quality,
      units: ['metric', 'imperial'].includes(saved.units) ? saved.units : defaults.units,
      sensitivity: Number.isFinite(saved.sensitivity) ? Math.min(2, Math.max(.4, saved.sensitivity)) : defaults.sensitivity,
      volume: Number.isFinite(saved.volume) ? Math.min(1, Math.max(0, saved.volume)) : defaults.volume,
      'speed-effects': typeof saved['speed-effects'] === 'boolean' ? saved['speed-effects'] : defaults['speed-effects'],
    }
  } catch {
    return { ...defaults }
  }
}

function updateSettings() {
  world?.setQuality(settings.quality)
  effects?.setVolume(settings.volume)
  effects?.setQuality({ low: .8, balanced: 1.2, high: 1.65 }[settings.quality])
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

function simPosition(place) {
  return { lat: place.latitude, lon: place.longitude }
}

function announce(message, seconds = 3.5) {
  callout.textContent = message
  callout.hidden = !message
  state.calloutTime = seconds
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
    dragFallback = true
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
}

function setScreen(screen) {
  state.screen = screen
  document.body.dataset.state = screen
  byId('welcome').hidden = screen !== 'welcome'
  updateHUDVisibility()
}

function updateHUDVisibility() {
  byId('hud').hidden = state.screen === 'welcome' || !state.showHUD
  document.body.dataset.hud = state.showHUD ? 'visible' : 'hidden'
  updateCapture()
}

function pause() {
  if (state.screen !== 'playing') return
  setScreen('paused')
  clearMovement()
  unlockLook()
  showMenuScreen('pause')
  byId('return-globe').hidden = !world.realm
  menu.showModal()
  byId('resume').focus()
}

function resume() {
  if (state.screen !== 'paused') return
  searchRequest?.abort()
  clearMovement()
  menu.close()
  setScreen('playing')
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
  const wonder = place.id === BABYLON.id
  world.leaveBabylon()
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

  const startDrop = (ground, clearBuilding = false) => {
    if (wonder) {
      const approach = world.babylonDrop()
      state.drop = null
      flight.heading = approach.heading
      flight.recover(approach)
      flight.pitch = flight.steeringPitch = approach.pitch
      world.resetFollowCamera()
      return
    }
    const origin = clearBuilding ? world.clearDropPosition(lat, lon, ground) : { lat, lon }
    state.drop = { lat: origin.lat, lon: origin.lon, ground, elapsed: 0, name: place.name, revealed: false }
    flight.drop({ ...origin, ground, altitude: ground + DROP_HEIGHT, heading, cinematic: true, maxDropDrift: 38 })
    flight.pitch = -.79
    world.resetFollowCamera()
  }

  startDrop(world.getGround(lat, lon) ?? 0)
  announce(wonder ? 'Hold W to fly through the mirage' : `Drop point · ${place.name}`, wonder ? 8 : 4.5)
  updateHUD()
  let timer
  try {
    const sampled = await Promise.race([
      wonder ? world.prepareBabylon() : world.prepareDrop(lat, lon),
      new Promise(resolve => { timer = setTimeout(() => resolve(undefined), 1700) }),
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

function announceWonderCrossing(crossing) {
  if (crossing === 'unavailable') {
    announce('The Hanging Gardens could not load', 4)
    return
  }
  state.drop = null
  state.openingDrop = false
  state.cruiseSpeed = null
  lastMode = flight.mode
  if (state.target?.id === BABYLON.id) setDestination(null)
  const message = crossing === 'entered' ? 'Hanging Gardens of Babylon · X to hover' : 'Back above Babylon'
  announce(message, 4)
  if (!preferredMotion.matches) {
    portalFade?.cancel()
    portalFade = byId('wonder-transition').animate([{ opacity: .62 }, { opacity: 0 }], { duration: 580, easing: 'ease-out' })
  }
}

function recoverFlight() {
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
  const names = { pause: 'Paused', location: 'Set location', scenery: 'Scenery', controls: 'Controls', settings: 'Settings' }
  byId('menu-title').textContent = names[name]
  for (const screen of Object.keys(names)) byId(`screen-${screen}`).hidden = screen !== name
  if (name === 'location') {
    renderLocalResults()
    query.focus()
    if (!world?.google.active) {
      void loadLocalPlaces().then(count => {
        cityCount = count
        if (!byId('screen-location').hidden && menu.open && !searchRequest) renderLocalResults()
      }).catch(() => {})
    }
  } else if (name === 'pause' && menu.open) {
    byId('resume').focus()
  }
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
      addAction('Guide to', place, () => { setDestination(place, true); resume() }),
      addAction('Drop in', place, () => { setDestination(place); resume(); void dropAt(place) }),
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
      : await searchPlaces(text, { signal: request.signal })
    if (request.signal.aborted) return
    showResults(places)
    searchStatus.textContent = places.length ? '' : 'No matches. Try adding the city or postal code.'
  } catch {
    if (!request.signal.aborted) searchStatus.textContent = google
      ? 'Google address lookup is unavailable. Check Maps JavaScript API, Geocoding API, and key restrictions, or switch to open scenery.'
      : 'Address lookup is unavailable. You can still search for cities and landmarks.'
  }
})

function updateScenery(status, message) {
  const active = status === 'active'
  document.body.dataset.scenery = active ? 'google' : 'open'
  byId('scenery-status').textContent = message
  byId('google-connect').disabled = status === 'loading' || active
  byId('google-disconnect').hidden = status !== 'loading' && !active
  byId('open-search-credit').hidden = active
  byId('google-search-credit').hidden = !active
  byId('collision-credits').hidden = !active
  searchRequest?.abort()
  searchRequest = null
  if (state.target && (active ? state.target.source !== 'catalog' : state.target.source === 'google')) setDestination(null)
  if (menu.open && !byId('screen-location').hidden) renderLocalResults()
  if (state.screen !== 'welcome') updateHUD()
}

if (hostedGoogleKey) {
  byId('google-key-label').hidden = true
  byId('google-key').hidden = true
}
byId('google-origin').textContent = `This game's browser origin is ${location.origin}.`
byId('google-form').addEventListener('submit', event => {
  event.preventDefault()
  const keyField = byId('google-key')
  const key = hostedGoogleKey || keyField.value.trim()
  keyField.value = ''
  void world.google.connect(key)
})
byId('google-disconnect').addEventListener('click', () => world.google.disconnect())

play.addEventListener('click', () => {
  if (!world || state.screen !== 'welcome') return
  setScreen('playing')
  effects?.unlockAudio()
  lockLook()
  void dropAt(openingCities[Math.floor(Math.random() * openingCities.length)], true)
})
byId('pause').addEventListener('click', pause)
byId('resume').addEventListener('click', resume)
byId('return-globe').addEventListener('click', () => {
  if (!world.realm) return
  world.leaveBabylon(flight, { hover: true })
  announceWonderCrossing('left')
  resume()
})
byId('menu-close').addEventListener('click', resume)
byId('clear-target').addEventListener('click', () => setDestination(null))
capture.addEventListener('click', lockLook)
document.querySelectorAll('[data-screen]').forEach(button => {
  button.addEventListener('click', () => showMenuScreen(button.dataset.screen))
})
menu.addEventListener('cancel', event => { event.preventDefault(); resume() })

for (const type of ['pointerlockchange', 'webkitpointerlockchange']) {
  document.addEventListener(type, () => {
    lockPending = false
    if (pointerLocked() && (state.cursorFree || state.screen !== 'playing')) unlockLook()
    if (!pointerLocked() && state.screen === 'playing' && !state.cursorFree) pause()
    updateCapture()
  })
}
for (const type of ['pointerlockerror', 'webkitpointerlockerror']) {
  document.addEventListener(type, () => {
    lockPending = false
    dragFallback = true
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
document.addEventListener('visibilitychange', () => { if (document.hidden) pause() })

window.addEventListener('keydown', event => {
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
  byId('heading').textContent = `${heading.number}° ${heading.name}`
  byId('bearing-left').textContent = `${direction(flight.heading - Math.PI / 6).number}°`
  byId('bearing-right').textContent = `${direction(flight.heading + Math.PI / 6).number}°`
  byId('speed').textContent = number.format(flight.speed * (imperial ? 2.236936 : 3.6))
  byId('speed-unit').textContent = imperial ? ' MPH' : ' KM/H'
  byId('altitude').textContent = number.format(shownAltitude)
  byId('altitude-unit').textContent = imperial ? ' FT' : ' M'
  const scale = flight.travelTimeScale
  const travel = scale > 1.05 ? ` · ${Number(scale.toFixed(1))}× travel` : ''
  byId('mach').textContent = `Mach ${flight.mach.toFixed(2)}${travel}`
  const labels = { drop: 'Free fall', crash: flight.crashPhase === 'stunned' ? 'Stunned'
    : flight.crashPhase === 'rebound' ? 'Crash' : 'Recovering', ground: 'On foot', jump: 'Jumping', flight: 'In flight' }
  const mode = flight.mode === 'flight' && flight.mach >= 1 ? 'Supersonic' : labels[flight.mode]
  byId('flight-mode').textContent = mode
  const view = state.camera === 'first' ? 'First person' : 'Chase camera'
  byId('camera-mode').textContent = state.cruiseSpeed === null ? view : `${view} · Cruise hold`
  byId('position').textContent = `${coordinate(flight.lat, 'N', 'S')}  ·  ${coordinate(flight.lon, 'E', 'W')}`
  byId('suit-wear').textContent = `Suit wear ${number.format(flight.wear * 100)}%`
  byId('mast-status').textContent = flight.altitude >= MAX_ALTITUDE - 2 ? 'Flight ceiling' : mode
  byId('photo-district').hidden = !world?.photoDistrict
  byId('photo-district').textContent = world?.photoDistrict ?? ''
  if (state.target) {
    const target = simPosition(state.target)
    const distance = distanceBetween(flight, target)
    const headingToTarget = direction(bearingBetween(flight, target))
    const units = imperial ? 'mi' : 'km'
    const displayedDistance = distance / (imperial ? 1609.344 : 1000)
    const range = displayedDistance < .1 ? (imperial ? `${number.format(distance * 3.28084)} ft` : `${number.format(distance)} m`)
      : `${displayedDistance < 10 ? displayedDistance.toFixed(1) : number.format(displayedDistance)} ${units}`
    byId('target-data').textContent = distance < 25 ? 'Destination reached'
      : `${range} · ${headingToTarget.number}° ${headingToTarget.name} · Direct ETA ${timeLabel(flight.etaTo(target))}`
  }
}

function animate(now) {
  if (!world) return
  const dt = Math.min(.4, Math.max(0, (now - (lastTick || now)) / 1000))
  lastTick = now
  requestAnimationFrame(animate)
  if (state.screen === 'welcome') {
    if (!preferredMotion.matches) orbitTime += dt
    world.orbit(orbitTime)
    return
  }

  const playing = state.screen === 'playing'
  if (playing && !state.pendingDrop) world.tuneResolution(dt)
  const firstPerson = state.camera === 'first'
  const running = pressed('ShiftLeft', 'ShiftRight')
  const forwardInput = Number(pressed('KeyW', 'ArrowUp')) - Number(pressed('KeyS', 'ArrowDown'))
  const strafeInput = Number(pressed('KeyD', 'ArrowRight')) - Number(pressed('KeyA', 'ArrowLeft'))
  const drop = state.drop
  const motion = settings['speed-effects']
  let impact = 0
  if (playing && !state.pendingDrop) {
    if (flight.mode === 'drop' && drop) drop.elapsed += dt
    const brake = pressed('KeyX')
    if (brake || forwardInput < 0) state.cruiseSpeed = null
    const previous = world.realm || world.nearBabylon(flight) ? { lat: flight.lat, lon: flight.lon, altitude: flight.altitude } : undefined
    flight.step(dt, {
      forward: state.cruiseSpeed === null ? forwardInput : 0, strafe: strafeInput, run: running,
      brake, jump: pressed('Space'), jumpPressed, ascend: pressed('Space'), descend: pressed('KeyC'),
      cruiseSpeed: state.cruiseSpeed,
    }, sampleLandingSurface, traceBuildings, resolveBuildingInterior)
    const crossing = world.advanceWonder(previous, flight)
    jumpPressed = false
    state.lookImpulse *= Math.exp(-dt * 5)
    const headingError = flight.heading - (flight.travelHeading ?? flight.heading)
    const turn = Math.atan2(Math.sin(headingError), Math.cos(headingError))
    const bank = flight.mode === 'flight' ? turn * .56 + flight.sideSpeed / (20 + flight.speed) * .55
      : strafeInput * .10
    const bankTarget = Math.max(-.68, Math.min(.68, bank + state.lookImpulse))
    state.bank += (bankTarget - state.bank) * (1 - Math.exp(-dt * 6))
    if (flight.mode === 'ground' && lastMode !== 'ground') {
      state.cruiseSpeed = null
      if (state.openingDrop) {
        state.openingDrop = false
        state.camera = 'chase'
      }
      if (lastMode === 'drop' || lastMode === 'crash') {
        flight.pitch = -.09
        announce('W + Shift + Space to launch · Space twice also works', 6)
      }
    }
    if (flight.mode === 'crash' && lastMode !== 'crash') {
      state.camera = 'chase'
      state.openingDrop = false
      state.cruiseSpeed = null
    }
    if (flight.mode === 'drop' && drop && !drop.revealed && flight.altitude - drop.ground < 695) {
      drop.revealed = true
      announce(drop.name, 2.5)
    }
    if (flight.mode === 'flight' && lastMode !== 'flight' && lastMode !== 'crash' && state.target?.id !== BABYLON.id) {
      announce('Shift + W to boost · X to hover · C to descend', 4)
    }
    if (lastBoom !== flight.boomCount) announce('Sound barrier crossed', 2)
    if (lastImpact !== flight.impactCount) {
      impact = flight.impact
      const imperial = settings.units === 'imperial'
      const speed = number.format(flight.impactSpeed * (imperial ? 2.236936 : 3.6))
      const kind = flight.impactKind === 'wall' ? 'Building impact' : flight.mode === 'crash' ? 'Crash landing' : 'Hard landing'
      announce(`${kind} · ${speed} ${imperial ? 'mph' : 'km/h'} · Suit wear ${number.format(flight.wear * 100)}%`, 3.2)
    }
    if (flight.crashPhase !== lastCrashPhase && flight.crashPhase === 'stunned') announce('Stunned · Controls return after recovery', 1.7)
    if (crossing) announceWonderCrossing(crossing)
    lastImpact = flight.impactCount
    lastBoom = flight.boomCount
    lastMode = flight.mode
    lastCrashPhase = flight.crashPhase
    if (state.calloutTime > 0) {
      state.calloutTime -= dt
      if (state.calloutTime <= 0) callout.hidden = true
    }
  }

  const falling = flight.mode === 'drop' && drop
  const view = falling ? dropView(drop.elapsed, flight.altitude - drop.ground, motion) : undefined
  if (playing || world.google.active !== world.googleDisplayed) {
    world.follow(flight, { firstPerson: state.camera === 'first', dt, bank: state.bank, speedEffects: motion, dropView: view })
    if (falling && !world.realm) clouds.draw(world.scene.camera, drop, settings.quality, world.google.elevationOffset(flight.lat, flight.lon))
    else clouds.hide()
  } else {
    world.render()
  }

  if (playing || state.screen !== effectScreen) {
    effects?.update(dt, {
      mode: flight.mode, firstPerson: state.camera === 'first',
      speed: flight.speed, mach: flight.mach, wear: flight.wear,
      impact, acceleration: flight.acceleration, boosting: flight.boosting,
      crashProgress: flight.crashProgress, crashStrength: flight.crashStrength,
      crashPhase: flight.crashPhase, impactKind: flight.impactKind,
      dropTurbulence: view?.turbulence ?? 0,
      pitch: flight.pitch, bank: state.bank, altitude: flight.altitude,
      travelPitch: flight.travelPitch, verticalSpeed: flight.verticalSpeed, launchProgress: flight.launchProgress,
      turnRate: flight.turnRate, forwardSpeed: flight.forwardSpeed, sideSpeed: flight.sideSpeed,
      groundSpeed: flight.groundSpeed, heightAboveSurface: Math.max(0, flight.altitude - flight.ground),
      pilotView: world.pilotView,
      gardenWater: world.gardenWaterLevel(flight), running, boom: flight.boom,
      paused: !playing, speedEffects: settings['speed-effects'],
    })
    effectScreen = state.screen
  }
  hudClock += dt
  if (hudClock >= .09 || firstPerson !== (state.camera === 'first')) {
    hudClock = 0
    updateHUD()
  }
}

function sampleLandingSurface(lat, lon) {
  const terrain = world.getGround(lat, lon)
  const roof = world.getBuildingRoof?.(lat, lon)
  return Number.isFinite(roof) ? Math.max(roof, terrain ?? -Infinity) : terrain
}

function traceBuildings(from, to) {
  return world.traceBuildings?.(from, to)
}

function resolveBuildingInterior(position) {
  return world.resolveBuildingInterior(position)
}

try {
  world = new EarthWorld(earth, { creditContainer: byId('cesium-credits'), onGoogleScenery: updateScenery })
  world.setQuality(settings.quality)
  world.orbit(0)
  try {
    effects = new AvatarEffects(byId('effects'))
    effects.setVolume(settings.volume)
    effects.setQuality({ low: .8, balanced: 1.2, high: 1.65 }[settings.quality])
  } catch (error) {
    console.warn('Character effects could not start.', error)
    byId('load-status').textContent = 'Flight is available. Character effects are unavailable on this device.'
  }
  if (effects) byId('load-status').hidden = true
  play.disabled = false
  requestAnimationFrame(animate)
} catch (error) {
  console.error('The Earth renderer could not start.', error)
  byId('mast-status').textContent = 'Globe unavailable'
  byId('load-status').textContent = 'The globe needs a browser with WebGL 2 and hardware acceleration.'
}
