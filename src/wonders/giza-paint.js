import * as THREE from 'three'
import { randomFrom } from './masonry.js'

// Painted decoration of the temple and the tomb: columns of picture writing, banded columns, a sky of stars.

const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')] }
const texture = (c, anisotropy, wrap = true) => { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = anisotropy; if (wrap) t.wrapS = t.wrapT = THREE.RepeatWrapping; return t }
const INK = ['#1f4e79', '#8e2f1d', '#2c6f62', '#1d1a17', '#b07d24']

/** One picture sign in a square of size s around (0, 0). */
function sign(c, k, s) {
  c.beginPath()
  const line = (...p) => { c.moveTo(p[0] * s, p[1] * s); for (let i = 2; i < p.length; i += 2) c.lineTo(p[i] * s, p[i + 1] * s) }
  switch (k % 14) {
    case 0: c.ellipse(-.02 * s, 0, .26 * s, .17 * s, -.35, 0, 7); c.moveTo(.32 * s, -.26 * s); c.arc(.22 * s, -.26 * s, .12 * s, 0, 7); c.fill(); c.beginPath(); line(-.2, .1, -.46, .3); line(.0, .15, .0, .42, .14, .42); line(.32, -.26, .46, -.2); c.stroke(); break      // bird
    case 1: line(-.42, 0, -.2, -.18, .18, -.18, .42, 0, .18, .12, -.2, .12, -.42, 0); c.stroke(); c.beginPath(); c.arc(0, -.03 * s, .11 * s, 0, 7); c.fill(); c.beginPath(); line(-.05, .12, -.1, .4); line(.1, .12, .3, .34, .42, .26); c.stroke(); break     // eye
    case 2: c.ellipse(0, -.22 * s, .13 * s, .2 * s, 0, 0, 7); c.stroke(); c.beginPath(); line(0, -.02, 0, .46); line(-.26, .06, .26, .06); c.stroke(); break                                                                       // life
    case 3: for (const y of [-.18, .06, .3]) line(-.44, y, -.33, y - .12, -.22, y, -.11, y - .12, 0, y, .11, y - .12, .22, y, .33, y - .12, .44, y); c.stroke(); break                                                                // water
    case 4: c.arc(0, 0, .3 * s, 0, 7); c.stroke(); c.beginPath(); c.arc(0, 0, .09 * s, 0, 7); c.fill(); break                                                                                                                      // sun
    case 5: c.moveTo(-.05 * s, .46 * s); c.quadraticCurveTo(-.2 * s, -.3 * s, .1 * s, -.46 * s); c.quadraticCurveTo(.2 * s, -.1 * s, 0, .1 * s); c.closePath(); c.fill(); c.beginPath(); line(-.05, .46, .02, .1); c.stroke(); break       // reed
    case 6: c.arc(0, .16 * s, .3 * s, Math.PI, 0); c.closePath(); c.fill(); break                                                                                                                                                  // loaf
    case 7: line(-.42, .1, -.42, -.12, .42, -.12, .42, .1, -.42, .1); c.stroke(); c.beginPath(); for (let i = -3; i < 4; i++) line(i * .11, -.12, i * .11, -.3); c.stroke(); break                                                   // board
    case 8: c.moveTo(-.44 * s, .1 * s); c.bezierCurveTo(-.3 * s, -.4 * s, -.1 * s, .4 * s, .1 * s, 0); c.bezierCurveTo(.2 * s, -.2 * s, .3 * s, -.2 * s, .44 * s, -.32 * s); c.stroke(); break                                          // snake
    case 9: line(-.4, .34, -.3, -.1, .3, -.1, .4, .34); c.stroke(); c.beginPath(); c.arc(0, -.28 * s, .13 * s, 0, 7); c.fill(); break
    case 10: c.ellipse(0, .06 * s, .4 * s, .2 * s, 0, 0, 7); c.fill(); for (let i = 0; i < 6; i++) { const x = (i < 3 ? -1 : 1) * (.18 + (i % 3) * .12); line(x, 0, x * 1.5, -.25 + (i % 3) * .28) } c.stroke(); break                     // scarab
    case 11: line(0, .46, 0, -.2); line(-.2, .46, .2, .46); for (const y of [-.36, -.26, -.16]) line(-.2, y, .2, y); c.stroke(); break                                                                                             // pillar
    case 12: line(-.44, -.06, .16, -.06); c.stroke(); c.beginPath(); c.ellipse(.28 * s, -.02 * s, .16 * s, .11 * s, 0, 0, 7); c.fill(); c.beginPath(); line(-.44, -.06, -.44, .2); c.stroke(); break                                   // arm
    default: c.rect(-.32 * s, -.3 * s, .64 * s, .6 * s); c.rect(-.1 * s, 0, .2 * s, .3 * s); c.stroke()                                                                                                                             // house
  }
}
function writing(c, r, x0, y0, w, h, size, inks = INK) {
  for (let x = x0 + size * .6; x < x0 + w - size * .3; x += size * 1.25) for (let y = y0 + size * .6; y < y0 + h - size * .4; y += size * 1.04) {
    c.save(); c.translate(x, y); c.fillStyle = c.strokeStyle = inks[Math.floor(r() * inks.length)]; c.lineWidth = Math.max(1.2, size * .085)
    if (r() < .3) { for (const s of [-1, 1]) { c.save(); c.translate(s * size * .26, 0); sign(c, Math.floor(r() * 14), size * .52); c.restore() } } else sign(c, Math.floor(r() * 14), size * .92)
    c.restore()
  }
}
function cartouche(c, r, x, y, w, h) {
  c.save(); c.fillStyle = '#d2a441'; c.strokeStyle = '#7c2a1a'; c.lineWidth = w * .07; c.beginPath(); c.roundRect(x, y, w, h, w / 2); c.fill(); c.stroke(); c.fillStyle = '#7c2a1a'; c.fillRect(x - w * .12, y + h, w * 1.24, w * .1)
  for (let i = 0; i < 4; i++) { c.save(); c.translate(x + w / 2, y + h * (.18 + i * .215)); c.fillStyle = c.strokeStyle = '#1b3f63'; c.lineWidth = w * .06; sign(c, Math.floor(r() * 14), w * .62); c.restore() }
  c.restore()
}
/** Worn paint: chips and rubbed patches that show the stone. */
function wear(c, r, w, h, stone, amount) {
  c.save(); c.fillStyle = stone
  for (let i = 0; i < amount; i++) { const x = r() * w, y = r() * h, s = 2 + r() ** 5 * 34; c.globalAlpha = .25 + r() * .6; c.beginPath(); for (let k = 0; k < 7; k++) { const a = k / 7 * 6.283, q = s * (.5 + r() * .7); c.lineTo(x + Math.cos(a) * q * 1.3, y + Math.sin(a) * q) } c.fill() }
  c.restore()
}

/** A bundled papyrus column, unrolled: u once around, v from foot to top. */
export function columnPaint(anisotropy) {
  const [c, x] = canvas(1024, 2048), r = randomFrom(41), W = 1024, H = 2048; x.fillStyle = '#d9c094'; x.fillRect(0, 0, W, H)
  const at = v => H * (1 - v), band = (v0, v1, color) => { x.fillStyle = color; x.fillRect(0, at(v1), W, at(v0) - at(v1)) }
  // foot: painted sheaths; shaft: rings of writing, a scene and cartouches; neck ties; an open flower on top
  for (let i = 0; i < 16; i++) { x.fillStyle = i % 2 ? '#2c6f62' : '#1f4e79'; x.beginPath(); x.moveTo(i * 64, at(.05)); x.quadraticCurveTo(i * 64 + 32, at(.21), i * 64 + 64, at(.05)); x.fill() }
  band(.19, .196, '#7c2a1a'); band(.2, .222, '#d2a441'); band(.226, .232, '#1f4e79'); writing(x, r, 0, at(.33), W, at(.24) - at(.33), 44); band(.335, .341, '#7c2a1a'); band(.345, .351, '#1f4e79')
  for (let i = 0; i < 8; i++) { cartouche(x, r, i * 128 + 10, at(.53), 54, 300); writing(x, r, i * 128 + 66, at(.545), 58, at(.36) - at(.545), 30) }
  band(.56, .566, '#1f4e79'); band(.57, .592, '#8e2f1d'); band(.596, .602, '#d2a441'); writing(x, r, 0, at(.70), W, at(.61) - at(.70), 40, ['#1f4e79', '#1d1a17'])
  for (let i = 0; i < 5; i++) band(.715 + i * .0175, .728 + i * .0175, ['#1f4e79', '#d2a441', '#8e2f1d', '#d2a441', '#2c6f62'][i])
  for (let i = 0; i < 24; i++) { const u = i * W / 24, w = W / 24; x.fillStyle = i % 2 ? '#2c6f62' : '#d8c79a'; x.beginPath(); x.moveTo(u, at(.81)); x.quadraticCurveTo(u + w / 2, at(1.02), u + w, at(.81)); x.fill(); x.fillStyle = i % 2 ? '#8e2f1d' : '#1f4e79'; x.beginPath(); x.moveTo(u + w * .25, at(.81)); x.quadraticCurveTo(u + w / 2, at(.93), u + w * .75, at(.81)); x.fill() }
  wear(x, r, W, H, '#d3bb8f', 1500); return texture(c, anisotropy)
}

/** Yellow walls of a royal burial chamber: registers of writing, gods and offerings, over a dark foot. Tiles sideways. */
export function wallPaint(anisotropy) {
  const [c, x] = canvas(2048, 1024), r = randomFrom(97), W = 2048, H = 1024; x.fillStyle = '#d9ab55'; x.fillRect(0, 0, W, H)
  for (let i = 0; i < 4200; i++) { x.fillStyle = `rgba(${r() < .5 ? '120,74,24' : '250,214,130'},${(r() * .09).toFixed(3)})`; x.fillRect(r() * W, r() * H, 3 + r() * 26, 2 + r() * 5) }
  const rule = (y, h, color) => { x.fillStyle = color; x.fillRect(0, y, W, h) }
  // frieze of upright knots, then the scene, then a chequered line and the dark foot
  rule(0, 78, '#1f3f63'); for (let i = 0; i < 64; i++) { x.fillStyle = ['#c9962f', '#a33a20', '#2f7a68'][i % 3]; x.beginPath(); x.moveTo(i * 32 + 4, 76); x.lineTo(i * 32 + 9, 24); x.quadraticCurveTo(i * 32 + 16, 0, i * 32 + 23, 24); x.lineTo(i * 32 + 28, 76); x.fill() }
  rule(78, 7, '#1d1a17'); rule(92, 12, '#8e2f1d'); rule(108, 4, '#1d1a17')
  for (let i = 0; i < 8; i++) {
    const X = i * 256
    for (let k = 0; k < 4; k++) { x.strokeStyle = 'rgba(60,34,14,.55)'; x.lineWidth = 2; x.strokeRect(X + 8 + k * 60, 122, 60, 196) } writing(x, r, X + 4, 122, 244, 196, 44, ['#1b3f63', '#1d1a17', '#7c2a1a'])
    figure(x, r, X + 128, 850, 500, i)
  }
  rule(864, 6, '#1d1a17'); for (let i = 0; i < 128; i++) { x.fillStyle = i % 2 ? '#1f4e79' : '#e6d6ae'; x.fillRect(i * 16, 872, 16, 14) } rule(888, 6, '#1d1a17'); rule(896, 128, '#5d2015'); rule(904, 6, '#c9962f')
  wear(x, r, W, H, '#c39a56', 520); return texture(c, anisotropy)
}
/** A god, a queen or the king in profile, standing h pixels high on (x, y). */
function figure(c, r, x, y, h, kind) {
  c.save(); c.translate(x, y); const s = h / 100, flip = kind % 2 ? -1 : 1; c.scale(flip * s, s); const skin = ['#8a3d22', '#2f7a68', '#b5662f', '#23201e'][kind % 4], cloth = ['#f0e4c4', '#a33a20', '#f0e4c4', '#1f4e79'][(kind >> 1) % 4]
  const poly = (color, ...p) => { c.fillStyle = color; c.beginPath(); for (let i = 0; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]); c.closePath(); c.fill(); c.strokeStyle = '#1d1a17'; c.lineWidth = .55; c.stroke() }
  poly(skin, -9, 0, -8, -36, -1, -40, 0, -36, -3, 0, 2, 0, 2, 1.5, -9, 1.5); poly(skin, 5, 0, 1, -38, 7, -38, 11, 0, 17, 0, 17, 1.5, 5, 1.5)
  if (kind % 3 === 1) poly(cloth, -7, -62, 7, -62, 11, -6, -9, -6); else poly(cloth, -7, -48, 6, -48, 14, -27, -10, -25)
  poly(skin, -14, -72, 14, -72, 7, -47, -6, -47); poly('#1f4e79', -12, -73, 12, -73, 6, -65, -6, -65); poly('#c9962f', -8, -73, 8, -73, 4, -69, -4, -69)
  poly(skin, 12, -72, 15, -70, 24, -54, 36, -58, 37, -55, 23, -50, 11, -66); poly(skin, -14, -72, -11, -68, -13, -48, -11, -36, -14, -35, -17, -48)
  if (kind % 4 === 3) { poly(skin, -4, -74, 4, -74, 5, -82, 17, -84, 16, -87, 5, -90, 4, -100, 1, -91, -2, -99, -5, -88) }                                   // jackal's head
  else if (kind % 4 === 1) { poly('#1f4e79', -6, -73, 3, -73, 5, -88, -4, -90, -8, -84); poly('#e6d6ae', 2, -80, 5, -88, 11, -82, 8, -79) ; c.fillStyle = '#a33a20'; c.beginPath(); c.arc(0, -96, 6, 0, 7); c.fill(); c.stroke() }   // falcon under the sun
  else { poly('#1b3f63', -7, -70, -1, -74, 0, -89, -5, -90, -9, -84); poly(skin, -2, -74, 4, -75, 7, -80, 5, -88, -1, -89); poly(kind % 4 ? '#e6e0cc' : '#c9962f', -7, -88, 5, -88, 4, -96, 0, -104, -4, -97) }
  c.strokeStyle = '#5a3212'; c.lineWidth = 1.3; c.beginPath(); c.moveTo(36, 1); c.lineTo(36, -74); c.stroke(); c.restore()
  // an offering table before every second figure
  if (kind % 2 === 0) { c.save(); c.translate(x + 122, y); c.fillStyle = '#a33a20'; c.fillRect(-4, -110, 8, 110); c.fillStyle = '#e6d6ae'; c.fillRect(-40, -118, 80, 9); for (let i = 0; i < 6; i++) { c.fillStyle = ['#c9962f', '#2f7a68', '#8e2f1d'][i % 3]; c.beginPath(); c.ellipse(-32 + i * 13, -134, 6, 16, 0, 0, 7); c.fill() } c.restore() }
}

/** Night sky with golden five-pointed stars in close rows. */
export function starPaint(anisotropy) {
  const [c, x] = canvas(512, 512), r = randomFrom(7); x.fillStyle = '#142f56'; x.fillRect(0, 0, 512, 512)
  for (let i = 0; i < 900; i++) { x.fillStyle = `rgba(${r() < .5 ? '6,14,32' : '44,92,140'},.22)`; x.fillRect(r() * 512, r() * 512, 4 + r() * 22, 3 + r() * 9) }
  for (let k = 0; k < 4; k++) for (let i = 0; i < 4; i++) { const X = (i + .5 + (k % 2) * .5) * 128 % 512, Y = (k + .5) * 128; for (const X2 of [X, X - 512]) { x.fillStyle = '#e8b64a'; x.beginPath(); for (let p = 0; p < 10; p++) { const a = p * Math.PI / 5 - Math.PI / 2, q = p % 2 ? 9 : 44; x.lineTo(X2 + Math.cos(a) * q, Y + Math.sin(a) * q) } x.fill(); x.fillStyle = '#9c3a22'; x.beginPath(); x.arc(X2, Y, 6, 0, 7); x.fill() } }
  return texture(c, anisotropy)
}
