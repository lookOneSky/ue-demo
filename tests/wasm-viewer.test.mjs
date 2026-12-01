import assert from 'node:assert/strict'
import { test } from 'node:test'
import WasmViewer from '../src/utils/WasmViewer.js'
import { observeViewer } from '../src/utils/viewerWorkbench.js'
import { singletonListeners } from '../src/utils/DasViewerListeners.js'
import { requestUE, onUEEvent } from '../src/utils/demoRpc.js'
import { Camera } from '../src/components/lib/Scene/Camera.js'

function runtime(t, { installed = true, synchronous = false, workbench = true } = {}) {
  const intervals = new Map()
  const timeouts = new Map()
  const updates = []
  let nextTimer = 0
  const host = {
    setInterval(fn) { const id = ++nextTimer; intervals.set(id, fn); return id },
    clearInterval(id) { intervals.delete(id) },
    setTimeout(fn) { const id = ++nextTimer; timeouts.set(id, fn); return id },
    clearTimeout(id) { timeouts.delete(id) },
  }
  function transport(session = 'first') {
    const callbacks = new Map()
    const sent = []
    const native = {
      ready: true,
      session,
      sendMessage(message) {
        sent.push(JSON.parse(JSON.stringify(message)))
        if (synchronous) reply({ ...message, success: true, locationLLH: [108, 22, 30] })
        return true
      },
      addResponseEventListener(key, callback) { callbacks.set(key, callback) },
      removeResponseEventListener(key) { callbacks.delete(key) },
      onMessage(raw) { for (const callback of Array.from(callbacks.values())) callback(raw) },
    }
    const originalDescriptors = Object.getOwnPropertyDescriptors(native)
    function reply(message) { native.onMessage(typeof message === 'string' ? message : JSON.stringify(message)) }
    return { native, sent, callbacks, reply, originalDescriptors }
  }
  const first = transport()
  if (installed) host.ue = { dasPixelStreaming: first.native }
  const previous = globalThis.window
  singletonListeners.clear()
  globalThis.window = host
  const viewer = new WasmViewer({ host })
  const release = workbench ? observeViewer(viewer, { host }) : () => {}
  host.viewer = viewer
  updates.push({ viewer, ready: viewer.ready })
  viewer.events.addEventListener('connect', () => updates.push({ viewer, ready: true }))
  viewer.events.addEventListener('disconnect', () => updates.push({ viewer, ready: false }))
  function stop() {
    viewer.dispose()
    release()
  }
  t.after(() => {
    stop()
    singletonListeners.clear()
    if (previous === undefined) delete globalThis.window
    else globalThis.window = previous
  })
  return {
    host, viewer, first, updates, intervals, timeouts, transport, stop,
    poll() { for (const tick of intervals.values()) tick() },
    expire() { for (const [id, fn] of Array.from(timeouts)) { timeouts.delete(id); fn() } },
  }
}

test('an independent viewer waits for a late transport without changing the plugin object', t => {
  const env = runtime(t, { installed: false })
  assert.ok(env.host.viewer instanceof WasmViewer)
  assert.equal(env.host.viewer.ready, false)
  assert.deepEqual(env.updates.map(update => update.ready), [false])
  env.host.ue = { dasPixelStreaming: env.first.native }
  env.poll()
  assert.notEqual(env.host.viewer, env.first.native)
  assert.equal(env.host.viewer.ready, true)
  assert.equal(env.host.viewer.stream, undefined)
  assert.ok(env.host.viewer.events instanceof EventTarget)
  assert.deepEqual(env.updates.map(update => update.ready), [false, true])
  env.poll()
  assert.equal(env.updates.length, 2)
  env.stop()
  assert.deepEqual(Object.getOwnPropertyDescriptors(env.first.native), env.first.originalDescriptors)
  assert.equal(env.first.native.ready, true)
  assert.equal(env.host.viewer.ready, false)
  assert.equal(env.intervals.size, 0)
})

test('users can assign a new WasmViewer and call the existing SDK without workbench helpers', async t => {
  t.mock.method(console, 'log', () => {})
  const env = runtime(t, { synchronous: true, workbench: false })
  assert.equal(env.host.viewer, env.viewer)
  assert.deepEqual((await Camera.getCameraFlyInfoLLH()).locationLLH, [108, 22, 30])
  assert.deepEqual(Object.getOwnPropertyDescriptors(env.first.native), env.first.originalDescriptors)
  assert.equal(env.first.sent.length, 1)
})

test('the caller rebinds its viewer when a late native installer overwrites the global', async t => {
  t.mock.method(console, 'log', () => {})
  const env = runtime(t, { installed: false, synchronous: true, workbench: false })
  env.viewer.events.addEventListener('connect', () => { env.host.viewer = env.viewer })
  env.host.ue = { dasPixelStreaming: env.first.native }
  env.host.viewer = env.first.native
  env.poll()
  assert.equal(env.host.viewer, env.viewer)
  assert.deepEqual((await Camera.getCameraFlyInfoLLH()).locationLLH, [108, 22, 30])
  assert.equal(env.first.sent.length, 1)
  assert.deepEqual(Object.getOwnPropertyDescriptors(env.first.native), env.first.originalDescriptors)
})

test('constructing and disposing a WasmViewer leaves the caller global viewer untouched', t => {
  const env = runtime(t, { workbench: false })
  const existing = env.host.viewer
  const independent = new WasmViewer({ host: env.host })
  assert.equal(env.host.viewer, existing)
  independent.dispose()
  assert.equal(env.host.viewer, existing)
  assert.equal(env.first.native.ready, true)
})

test('normal RPCs and UE pushed events work without a pixel stream', async t => {
  const env = runtime(t)
  const commands = []
  env.host.viewer.events.addEventListener('ueCommand', event => commands.push(event.detail))
  const first = requestUE('Scene', 'getCurrentPawnType')
  const second = requestUE('Camera', 'getCameraFlyInfoLLH')
  env.first.reply({ ...env.first.sent[0], class: 'Other', value: 'ignore' })
  env.first.reply({ ...env.first.sent[1], value: 'second' })
  env.first.reply({ ...env.first.sent[0], value: 'first' })
  assert.deepEqual((await Promise.all([first, second])).map(reply => reply.value), ['first', 'second'])
  assert.equal(commands.length, 2)
  assert.ok(commands.every(command => command.sent))
  assert.equal(env.timeouts.size, 0)
  const messages = []
  const unsubscribe = onUEEvent('Scene', 'loaded', message => messages.push(message.name))
  env.first.reply({ class: 'Scene', function: 'emitMessage', messageName: 'loaded', message: '{"name":"南宁"}' })
  await Promise.resolve()
  unsubscribe()
  assert.deepEqual(messages, ['南宁'])
})

test('synchronous native replies wait until SDK callbacks and command UI are registered', async t => {
  t.mock.method(console, 'log', () => {})
  const env = runtime(t, { synchronous: true })
  const order = []
  env.host.viewer.events.addEventListener('ueCommand', () => order.push('command'))
  env.host.viewer.addResponseEventListener('ApiDemoWorkbench', () => order.push('response'))
  const result = await Camera.getCameraFlyInfoLLH()
  assert.deepEqual(result.locationLLH, [108, 22, 30])
  assert.deepEqual(order, ['command', 'response'])
  assert.equal(env.timeouts.size, 0)
})

test('disconnect rejects pending RPCs and refuses sends even before the next poll', async t => {
  const env = runtime(t)
  const pending = requestUE('Camera', 'getCameraFlyInfoLLH')
  env.first.native.ready = false
  assert.throws(() => env.host.viewer.sendMessage({ class: 'Scene', commandID: 'not-sent' }), /未就绪/)
  assert.equal(env.first.sent.length, 1)
  env.poll()
  await assert.rejects(pending, /已断开/)
  assert.equal(env.timeouts.size, 0)
  assert.equal(env.host.viewer.ready, false)
  env.first.native.ready = true
  env.poll()
  const retried = requestUE('Camera', 'getCameraFlyInfoLLH')
  env.first.reply({ ...env.first.sent.at(-1), success: true })
  assert.equal((await retried).success, true)
})

test('changing the session invalidates old requests and establishes a new UI session', async t => {
  const env = runtime(t)
  const pending = requestUE('Scene', 'getCurrentPawnType')
  const oldRequest = env.first.sent[0]
  env.first.native.session = 'second'
  assert.throws(() => env.host.viewer.sendMessage({ commandID: 'stale' }), /未就绪/)
  env.poll()
  await assert.rejects(pending, /已断开/)
  await Promise.resolve()
  assert.deepEqual(env.updates.map(update => update.ready), [true, false, true])
  const next = requestUE('Scene', 'getCurrentPawnType')
  env.first.reply({ ...oldRequest, value: 'old' })
  env.first.reply({ ...env.first.sent.at(-1), value: 'new' })
  assert.equal((await next).value, 'new')
})

test('SDK singleton response listeners survive replacement of the native object', async t => {
  t.mock.method(console, 'log', () => {})
  const env = runtime(t, { synchronous: true })
  await Camera.getCameraFlyInfoLLH()
  assert.equal(env.host.gInitListener, true)
  const second = env.transport('replacement')
  env.host.ue.dasPixelStreaming = second.native
  env.poll()
  await Promise.resolve()
  assert.equal(env.host.viewer, env.viewer)
  assert.deepEqual(Object.getOwnPropertyDescriptors(env.first.native), env.first.originalDescriptors)
  assert.equal(env.first.callbacks.size, 0)
  assert.ok(second.callbacks.size > 0)
  assert.deepEqual((await Camera.getCameraFlyInfoLLH()).locationLLH, [108, 22, 30])
  assert.equal(second.sent.length, 1)
})

test('workbench singleton listeners are restored when the caller selects a new viewer instance', async t => {
  t.mock.method(console, 'log', () => {})
  const env = runtime(t, { synchronous: true })
  await Camera.getCameraFlyInfoLLH()
  env.stop()
  const next = new WasmViewer({ host: env.host })
  const release = observeViewer(next, { host: env.host })
  env.host.viewer = next
  t.after(() => {
    next.dispose()
    release()
  })
  assert.deepEqual((await Camera.getCameraFlyInfoLLH()).locationLLH, [108, 22, 30])
  assert.equal(env.first.sent.length, 2)
})

test('command timeout reports the error and releases the SDK callback registration', t => {
  const env = runtime(t)
  const errors = []
  env.host.gmapClass = new Map([['Scene', new Map([['timeout-id', () => {}]])]])
  env.host.viewer.events.addEventListener('ueCommandError', event => errors.push(event.detail))
  env.host.viewer.sendMessage({ class: 'Scene', function: 'getCurrentPawnType', commandID: 'timeout-id' })
  env.expire()
  assert.match(errors[0].message, /超时/)
  assert.equal(env.host.gmapClass.get('Scene').size, 0)
  assert.equal(env.timeouts.size, 0)
})

test('unmount releases timers and pending RPCs while preserving native external subscribers', async t => {
  const env = runtime(t)
  const external = []
  // 原生的独立订阅不属于工作台。
  env.first.callbacks.set('external', raw => external.push(raw))
  const pending = requestUE('Scene', 'getCurrentPawnType')
  env.stop()
  env.stop()
  await assert.rejects(pending, /已断开/)
  assert.equal(env.intervals.size, 0)
  assert.equal(env.timeouts.size, 0)
  assert.deepEqual(Array.from(env.first.callbacks.keys()), ['external'])
  env.first.reply({ success: true })
  assert.equal(external.length, 1)
})

test('disposing an observed WasmViewer emits one dispose event and releases its pending work', async t => {
  const env = runtime(t)
  const lifecycle = []
  env.viewer.events.addEventListener('disconnect', () => lifecycle.push('disconnect'))
  env.viewer.events.addEventListener('dispose', () => lifecycle.push('dispose'))
  const pending = requestUE('Scene', 'getCurrentPawnType')
  env.stop()
  env.stop()
  await assert.rejects(pending, /已断开/)
  assert.deepEqual(lifecycle, ['disconnect', 'dispose'])
  assert.equal(env.intervals.size, 0)
  assert.equal(env.timeouts.size, 0)
  assert.equal(env.host.viewer, env.viewer)
  assert.equal(env.first.native.ready, true)
})

test('queued replies from a terminated session never enter the next session', async t => {
  const env = runtime(t, { synchronous: true })
  const received = []
  env.host.viewer.addResponseEventListener('ApiDemoOldPanel', raw => received.push(raw))
  env.host.viewer.sendMessage({ class: 'Scene', function: 'query' })
  env.first.native.session = 'next'
  env.poll()
  await Promise.resolve()
  assert.deepEqual(received, [])
})

test('reconnecting with the same session value still discards replies queued by the old connection', async t => {
  const env = runtime(t, { synchronous: true })
  const received = []
  env.viewer.addResponseEventListener('ApiDemoPanel', raw => received.push(JSON.parse(raw).function))
  env.viewer.sendMessage({ class: 'Scene', function: 'oldQuery' })
  env.first.native.ready = false
  env.poll()
  env.first.native.ready = true
  env.poll()
  await Promise.resolve()
  assert.equal(env.viewer.session, 'first')
  assert.deepEqual(received, [])
  env.viewer.sendMessage({ class: 'Scene', function: 'newQuery' })
  await Promise.resolve()
  assert.deepEqual(received, ['newQuery'])
})


test('unsubscribed or replaced callbacks do not receive an already queued reply', async t => {
  const env = runtime(t, { synchronous: true })
  const received = []
  env.host.viewer.addResponseEventListener('ApiDemoPanel', () => received.push('old'))
  env.host.viewer.sendMessage({ class: 'Scene', function: 'query' })
  env.host.viewer.removeResponseEventListener('ApiDemoPanel')
  env.host.viewer.addResponseEventListener('ApiDemoPanel', () => received.push('new'))
  await Promise.resolve()
  assert.deepEqual(received, [])
  env.host.viewer.sendMessage({ class: 'Scene', function: 'query' })
  await Promise.resolve()
  assert.deepEqual(received, ['new'])
})
