import { gunzipSync } from 'fflate'

// The few browser features that the place workers use, on top of what the game's own host offers. Loaded before
// everything else in each script context. The host is PlaceHost.cpp in the Unreal plugin.
const { host } = globalThis
const waiting = new Map()
let last = 0
const ask = (start, done) => { const id = ++last; waiting.set(id, done); start(id); return id }
/** The host answers here: the number of the question, a status, bytes, and a few words. */
host.done = (id, status, bytes, words) => {
  const done = waiting.get(id)
  waiting.delete(id)
  done?.(status, bytes, words)
}

const define = (name, value) => { globalThis[name] ??= value }
define('self', globalThis)
define('location', { href: 'game://' })
// The laser reader only starts in a worker, and this is how it knows one.
define('importScripts', () => { throw new Error('Scripts are bundled.') })
const line = values => values.map(value => value instanceof Error ? `${value.message}\n${value.stack ?? ''}` : typeof value === 'object' ? JSON.stringify(value) : String(value)).join(' ')
globalThis.console = Object.fromEntries(['log', 'info', 'warn', 'error', 'debug'].map(name => [name, (...values) => host.log(line(values))]))
define('performance', { now: () => host.now() })
globalThis.setTimeout = (work, wait = 0, ...values) => ask(id => host.timer(id, wait), () => work(...values))
globalThis.clearTimeout = id => { waiting.delete(id) }
globalThis.queueMicrotask ??= work => Promise.resolve().then(work)

class DOMException extends Error {
  constructor(message, name = 'Error') { super(message); this.name = name }
}
define('DOMException', DOMException)

class EventTarget {
  listeners = new Map()
  addEventListener(name, work, options) {
    if (!this.listeners.has(name)) this.listeners.set(name, [])
    this.listeners.get(name).push({ work, once: options?.once })
  }

  removeEventListener(name, work) { this.listeners.set(name, (this.listeners.get(name) ?? []).filter(one => one.work !== work)) }

  dispatchEvent(event) {
    this[`on${event.type}`]?.(event)
    const list = this.listeners.get(event.type) ?? []
    this.listeners.set(event.type, list.filter(({ once }) => !once))
    for (const { work } of list) work(event)
  }
}
define('EventTarget', EventTarget)

class AbortSignal extends EventTarget {
  aborted = false
  reason = undefined
  throwIfAborted() { if (this.aborted) throw this.reason }

  stop(reason) {
    if (this.aborted) return
    this.aborted = true
    this.reason = reason ?? new DOMException('Stopped.', 'AbortError')
    this.dispatchEvent({ type: 'abort' })
  }

  static timeout(wait) {
    const signal = new AbortSignal()
    setTimeout(() => signal.stop(new DOMException('Too slow.', 'TimeoutError')), wait)
    return signal
  }

  static any(signals) {
    const all = new AbortSignal()
    for (const signal of signals) signal.aborted ? all.stop(signal.reason) : signal.addEventListener('abort', () => all.stop(signal.reason), { once: true })
    return all
  }
}
define('AbortSignal', AbortSignal)
define('AbortController', class { signal = new AbortSignal(); abort(reason) { this.signal.stop(reason) } })

class Headers {
  values = new Map()
  constructor(from) { if (from) for (const [name, value] of from instanceof Headers ? from.values : Object.entries(from)) this.set(name, value) }
  get(name) { return this.values.get(name.toLowerCase()) ?? null }
  set(name, value) { this.values.set(name.toLowerCase(), String(value)) }
  has(name) { return this.values.has(name.toLowerCase()) }
}
define('Headers', Headers)

/** UTF-8, since the engine alone has no text decoder. */
define('TextDecoder', class {
  decode(source = new Uint8Array(0)) {
    const bytes = source instanceof ArrayBuffer ? new Uint8Array(source) : new Uint8Array(source.buffer, source.byteOffset, source.byteLength), parts = []
    let units = []
    for (let i = 0; i < bytes.length;) {
      const a = bytes[i++]
      let code = a
      if (a >= 240) code = (a & 7) << 18 | (bytes[i++] & 63) << 12 | (bytes[i++] & 63) << 6 | bytes[i++] & 63
      else if (a >= 224) code = (a & 15) << 12 | (bytes[i++] & 63) << 6 | bytes[i++] & 63
      else if (a >= 192) code = (a & 31) << 6 | bytes[i++] & 63
      if (code > 65535) units.push(55296 + (code - 65536 >> 10), 56320 + (code - 65536 & 1023))
      else units.push(code)
      if (units.length > 8000) {
        parts.push(String.fromCharCode(...units))
        units = []
      }
    }
    return parts.join('') + String.fromCharCode(...units)
  }
})
define('TextEncoder', class {
  encode(text) {
    const plain = unescape(encodeURIComponent(text)), bytes = new Uint8Array(plain.length)
    for (let i = 0; i < plain.length; i++) bytes[i] = plain.charCodeAt(i)
    return bytes
  }
})

class Blob {
  constructor(parts, { type = '' } = {}) {
    this.buffer = parts[0] instanceof ArrayBuffer ? parts[0] : parts[0].buffer.slice(parts[0].byteOffset, parts[0].byteOffset + parts[0].byteLength)
    this.size = this.buffer.byteLength
    this.type = type
  }

  async arrayBuffer() { return this.buffer }
}
define('Blob', Blob)

class Response {
  constructor(status, body, headers) { Object.assign(this, { status, body_: body ?? new ArrayBuffer(0), headers, ok: status >= 200 && status < 300 }) }
  async arrayBuffer() { return this.body_ }
  async text() { return new TextDecoder().decode(this.body_) }
  async json() { return JSON.parse(await this.text()) }
  async blob() { return new Blob([this.body_]) }
}
define('Response', Response)
globalThis.fetch = (url, { signal, headers } = {}) => new Promise((resolve, reject) => {
  if (signal?.aborted) return reject(signal.reason)
  const id = ask(id => host.fetch(id, String(url), new Headers(headers).get('range') ?? ''), (status, bytes, words) => {
    if (!status) return reject(new TypeError(`No answer from the server. ${words ?? ''}`))
    // Each line: name: value.
    const about = new Headers(Object.fromEntries((words ?? '').split('\n').filter(Boolean).map(text => [text.slice(0, text.indexOf(':')).trim(), text.slice(text.indexOf(':') + 1).trim()])))
    // Some hosts unpack what a server has packed, and some don't.
    const start = new Uint8Array(bytes, 0, Math.min(2, bytes.byteLength)), packed = status === 200 && about.get('content-encoding') === 'gzip' && start[0] === 0x1f && start[1] === 0x8b
    resolve(new Response(status, packed ? gunzipSync(new Uint8Array(bytes)).slice().buffer : bytes, about))
  })
  signal?.addEventListener('abort', () => {
    if (!waiting.delete(id)) return
    host.cancel(id)
    reject(signal.reason)
  }, { once: true })
})

/** Straight colours, not multiplied by their alpha. */
globalThis.createImageBitmap = blob => new Promise((resolve, reject) => ask(id => host.decode(id, blob.buffer), (status, bytes, words) => {
  if (!status) return reject(new Error('This picture could not be read.'))
  const [width, height] = words.split(',').map(Number)
  resolve({ width, height, data: new Uint8ClampedArray(bytes), close() {} })
}))

define('URL', class {
  constructor(path, base = '') { this.href = /^[a-z]+:/i.test(path) ? path : `${String(base).replace(/[^/]*$/, '')}${path.replace(/^\.\//, '')}` }
  toString() { return this.href }
})
define('document', { baseURI: 'game://' })

// Messages between contexts: plain values as text, and typed arrays beside them.
const KINDS = { Uint8Array, Uint8ClampedArray, Int8Array, Uint16Array, Int16Array, Uint32Array, Int32Array, Float32Array, Float64Array }
export function wrap(value) {
  const buffers = []
  const text = JSON.stringify(value, (_, one) => {
    if (one instanceof ArrayBuffer) return { $: 'ArrayBuffer', i: buffers.push(one) - 1 }
    if (one instanceof Blob) return { $: 'Blob', i: buffers.push(one.buffer) - 1 }
    if (ArrayBuffer.isView(one)) return { $: one.constructor.name, i: buffers.push(one.byteLength === one.buffer.byteLength ? one.buffer : one.buffer.slice(one.byteOffset, one.byteOffset + one.byteLength)) - 1 }
    // Not every number fits into the text.
    return typeof one === 'number' && !Number.isFinite(one) ? { $: 'number', i: String(one) } : one
  })
  return [text ?? 'null', buffers]
}
export function unwrap(text, buffers) {
  return JSON.parse(text, (_, one) => {
    if (!one?.$) return one
    if (one.$ === 'number') return Number(one.i)
    const buffer = buffers[one.i]
    return one.$ === 'ArrayBuffer' ? buffer : one.$ === 'Blob' ? new Blob([buffer]) : new KINDS[one.$](buffer)
  })
}

const workers = new Map()
/** From another context: 0 is the one that started this one. */
host.message = (from, text, ...buffers) => {
  const data = unwrap(text, buffers)
  if (from) workers.get(from)?.dispatchEvent({ type: 'message', data })
  else globalThis.onmessage?.({ data })
}
globalThis.postMessage = value => {
  const [text, buffers] = wrap(value)
  host.post(0, text, ...buffers)
}
define('Worker', class extends EventTarget {
  constructor(name) {
    super()
    this.id = host.spawn(String(name))
    workers.set(this.id, this)
  }

  postMessage(value) {
    const [text, buffers] = wrap(value)
    host.post(this.id, text, ...buffers)
  }

  terminate() {
    workers.delete(this.id)
    host.end(this.id)
  }
})

// The engine finishes this in the background, and tells its thread's run loop, which ours doesn't have.
if (globalThis.WebAssembly) {
  WebAssembly.instantiateStreaming = undefined
  WebAssembly.instantiate = async (source, imports) => {
    const module = source instanceof WebAssembly.Module ? source : new WebAssembly.Module(source), instance = new WebAssembly.Instance(module, imports)
    return module === source ? instance : { module, instance }
  }
}
