// Where an answer runs, in the words AI Chat shows: the model, the device
// or devices, and the memory each holds for it. Routes come from PeerSky
// (the AI mesh's plan and the first chunk of an answer) and from storage.
// Only names leave here, never a device's key.

// A route as the labels use it: device names only, never the devices' keys.
// Stages come as { id, name, layers } from PeerSky and as names from storage.
export function cleanRoute (route) {
  if (!route || typeof route !== 'object') return null
  const stages = (Array.isArray(route.stages) ? route.stages : [])
    .map((s) => String((typeof s === 'string' ? s : s?.name) || '').slice(0, 64))
  const out = {
    mode: route.mode === 'pipeline' ? 'pipeline' : 'delegate',
    executorName: String(route.executorName || '').slice(0, 64),
    local: route.local === true,
    // A stranger's device on the public mesh, which sends no name of its own.
    public: route.public === true,
    stages
  }
  // With Automatic the mesh picked the model for the question: its name, from
  // the route's choice (PeerSky) or as storage kept it.
  const picked = route.choice && typeof route.choice === 'object' ? route.choice.model : null
  const model = String((picked && (picked.name || picked.alias)) || (typeof route.model === 'string' ? route.model : '')).trim().slice(0, 128)
  if (model) out.model = model
  // A mixture of experts too big for the devices' memory: the device that
  // runs it reads experts from its disk, so the answer comes slowly.
  if (route.storage === true) out.storage = true
  // The devices that carried the answer on, each after the one before stopped.
  if (Array.isArray(route.continued) && route.continued.length) {
    out.continued = route.continued.slice(-4).map((name) => String(name || '').slice(0, 64))
  }
  // The devices that run it and the memory each holds for it, by name only.
  // In a split, the layers each one ran and its part of the model too.
  const devices = (Array.isArray(route.devices) ? route.devices : []).slice(0, 16)
    .filter((d) => d && typeof d === 'object')
    .map((d) => ({
      name: String(d.name || '').slice(0, 64),
      bytes: Number.isFinite(d.bytes) && d.bytes > 0 ? Math.round(d.bytes) : 0,
      self: d.self === true,
      ...(Number.isInteger(d.layers) && d.layers >= 0 && d.layers <= 4096 ? { layers: d.layers } : {}),
      ...(Number.isFinite(d.modelBytes) && d.modelBytes > 0 ? { modelBytes: Math.round(d.modelBytes) } : {})
    }))
  if (devices.length) out.devices = devices
  return out
}

/**
 * A route with how another device split the answer, as PeerSky says at its
 * end ({ served: { devices } }): those devices, by name, take the place of
 * the one the answer went to.
 */
export function withServed (route, served) {
  const devices = Array.isArray(served?.devices) ? served.devices : []
  if (!route || devices.length < 2) return route
  return cleanRoute({ ...route, devices: devices.map((d) => ({ ...d, self: false })) })
}

/**
 * How a split ran, under its answer, as PeerSky on the phone says it:
 * "Layers per device: MacBook 40 (19.8 GB) · Studio 40 (19.6 GB)", the
 * layers each device ran and its part of the model. '' for an answer one
 * device ran.
 */
export function splitText (route) {
  const list = layered(route)
  if (list.length < 2) return ''
  return 'Layers per device: ' + list.map((d) => {
    const name = `${d.name || (d.self ? 'This computer' : 'Another device')} ${d.layers}`
    return d.modelBytes > 0 ? `${name} (${(d.modelBytes / GB).toFixed(1)} GB)` : name
  }).join(' \u00B7 ')
}

// The devices of a route that say which layers they ran.
function layered (route) {
  return (Array.isArray(route?.devices) ? route.devices : []).filter((d) => Number.isInteger(d.layers))
}

export function isSplit (route) {
  return route.mode === 'pipeline' && route.stages.length > 1
}

// Whether prompts leave this computer. A split keeps the text here but sends
// what the model makes of it to the other devices.
export function leavesComputer (route) {
  return !!route && (!route.local || isSplit(route))
}

// "on this computer", "on Studio Mac", "split across 3 devices",
// "on the public mesh"
export function whereText (route) {
  if (route.public) return 'on the public mesh'
  if (isSplit(route)) return `split across ${route.stages.length} devices`
  if (route.local) return 'on this computer'
  return `on ${route.executorName || 'another device'}`
}

/**
 * Where an answer ran, above it, as PeerSky on the phone says it: "On this
 * computer", "On Studio Mac", "On Studio Mac, split across 3 devices" when
 * its layers ran on several (as planned, or as the device it went to split
 * it), "On the public mesh", and ", from disk" when the device that ran it
 * read experts from its disk. '' with no route.
 */
export function answerWhere (route) {
  if (!route) return ''
  const devices = Math.max(isSplit(route) ? route.stages.length : 0, layered(route).length)
  const device = route.local ? 'this computer' : route.executorName || 'another device'
  const where = route.public
    ? 'On the public mesh'
    : devices > 1 ? `On ${device}, split across ${devices} devices` : `On ${device}`
  return route.storage ? `${where}, from disk` : where
}

/**
 * The line above an answer, as on the phone: the model, then where it ran,
 * "Qwen3.5 4B · On Studio Mac". '' when PeerSky says neither.
 * @param {object|null} route cleanRoute's
 * @param {string} [model] The model's name, when the route has none.
 */
export function answerLine (route, model = '') {
  return [route?.model || model, answerWhere(route)].filter(Boolean).join(' \u00B7 ')
}

// The devices of a split, by name.
export function stageNames (route) {
  return isSplit(route) ? route.stages.filter(Boolean).join(', ') : ''
}

const GB = 1024 ** 3

/**
 * The devices running an answer and the memory each uses for it, said as
 * memory so nobody reads it as the model's size: "MacBook · 3.1 GB memory
 * in use", or with several "Memory in use: MacBook 3.1 GB · Studio 5.2 GB".
 * '' when the route names none.
 */
export function devicesText (route) {
  const list = (Array.isArray(route?.devices) ? route.devices : []).filter((d) => d.bytes > 0)
    .map((d) => ({ name: d.name || (d.self ? 'This computer' : 'Another device'), size: `${(d.bytes / GB).toFixed(1)} GB` }))
  if (list.length === 0) return ''
  if (list.length === 1) return `${list[0].name} \u00B7 ${list[0].size} memory in use`
  return 'Memory in use: ' + list.map((d) => `${d.name} ${d.size}`).join(' \u00B7 ')
}

/**
 * The model an answer runs on, by one name everywhere: the name the model
 * menu gives it (what the person picks from), else the route's own, else
 * the one picked in the menu.
 * @param {object|null} route cleanRoute's
 * @param {object|null} raw The route as PeerSky sent it, with its choice.
 * @param {{ picked?: string, entries?: Array<{ id: string, name: string }> }} menu
 */
export function modelName (route, raw = null, { picked = '', entries = [] } = {}) {
  const chosen = raw?.choice?.model?.id
  const listed = chosen ? entries.find((e) => e.id === chosen)?.name : ''
  return listed || route?.model || picked || ''
}

/**
 * The model and where it runs, after Thinking: "Qwen3.5 9B on Studio".
 * With Automatic the route's choice names the model, by the name the model
 * menu gives it. Before any route, the model picked in the menu.
 * @param {object|null} route cleanRoute's
 * @param {object|null} raw The route as PeerSky sent it, with its choice.
 * @param {{ picked?: string, entries?: Array<{ id: string, name: string }>, builtin?: boolean }} menu
 */
export function labelFor (route, raw = null, { picked = '', entries = [], builtin = true } = {}) {
  const name = modelName(route, raw, { picked, entries })
  if (!route) return name || (builtin ? 'Automatic' : '')
  const where = whereText(route)
  return name ? `${name} ${where}` : where.charAt(0).toUpperCase() + where.slice(1)
}

// Why the person's devices hold an answer, as they say it (the AI mesh's
// busy why).
const DEVICE_WHY = new Set(['memory', 'slots', 'loading'])

/**
 * The Thinking line while an answer waits its turn, or '' once it does not:
 * { reason: 'memory' | 'busy', ahead, why, devices } as PeerSky passes it on,
 * worded as the other steps AI Chat shows are (status.js), and as PeerSky on
 * the phone says it. devices are the person's devices it waits on, by name,
 * each with why when it says: "Waiting for Studio to free up memory". A
 * stranger's device on the public mesh is never named and says no why: the
 * words stay general. The model loading on this computer itself comes with
 * no devices at all: "Loading Qwen3.5 9B". model: the model's name, when
 * known.
 */
export function waitText (waiting, { model = '' } = {}) {
  if (!waiting || typeof waiting !== 'object') return ''
  const names = (Array.isArray(waiting.devices) ? waiting.devices : [])
    .map((d) => String(d?.name || '').replace(/\s+/g, ' ').trim().slice(0, 30)).filter(Boolean)
  const who = names.length <= 2 ? names.join(' and ') : `${names[0]} and ${names.length - 1} more`
  const name = String(model || '').replace(/\s+/g, ' ').trim().slice(0, 60)
  // The device that was running the answer has gone quiet, and the AI mesh
  // goes on: it waits for it, or moves the answer to another device.
  if (waiting.reason === 'silent') return who ? `${who} ${names.length === 1 ? 'is' : 'are'} not answering. Still trying.` : 'A device is not answering. Still trying.'
  if (!names.length && !Array.isArray(waiting.devices) && waiting.why === 'loading') return name ? `Loading ${name}` : 'Loading the model'
  if (who && waiting.why === 'memory') return `Waiting for ${who} to free up memory`
  if (who && waiting.why === 'loading') return name ? `Loading ${name} on ${who}` : `Loading the model on ${who}`
  if (who && waiting.why === 'slots') return `Waiting for ${who} to finish other requests`
  if (waiting.reason === 'busy') return who ? `Waiting for ${who} to be free` : 'Waiting for one of your devices to be free'
  const ahead = Number.isInteger(waiting.ahead) && waiting.ahead > 0 ? ` (${waiting.ahead} ahead)` : ''
  return `Waiting for another answer${who ? ` on ${who}` : ''} to finish${ahead}`
}

/**
 * Whether a wait is for devices that hold no memory for the answer yet:
 * short of memory, busy with other requests or still loading the model.
 * The memory the plan counts on them is not in use then.
 */
export function waitsOnDevices (waiting) {
  return !!waiting && typeof waiting === 'object' && DEVICE_WHY.has(waiting.why) && Array.isArray(waiting.devices) && waiting.devices.length > 0
}
