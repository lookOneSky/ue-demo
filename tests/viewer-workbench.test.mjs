import assert from 'node:assert/strict'
import { getEventListeners } from 'node:events'
import { test } from 'node:test'
import { observeViewer } from '../src/utils/viewerWorkbench.js'
import { requestUE } from '../src/utils/demoRpc.js'
import { singletonListeners } from '../src/utils/DasViewerListeners.js'

function runtime(t) {
  class Viewer {
    constructor() {
      this.stream = new EventTarget()
      this.callbacks = new Map()
      this.sent = []
      this.disposed = 0
    }

    sendMessage(message) { this.sent.push(message) }
    addResponseEventListener(key, callback) { this.callbacks.set(key, callback) }
    removeResponseEventListener(key) { this.callbacks.delete(key) }
    dispose() { this.disposed++ }
  }
  const viewer = new Viewer()
  const timeouts = new Map()
  let nextTimer = 0
  const host = {
    viewer,
    setTimeout(fn) { const id = ++nextTimer; timeouts.set(id, fn); return id },
    clearTimeout(id) { timeouts.delete(id) },
  }
  const originalDescriptors = Object.getOwnPropertyDescriptors(viewer)
  const previous = globalThis.window
  globalThis.window = host
  singletonListeners.clear()
  const release = observeViewer(viewer, { host })
  t.after(() => {
    release()
    singletonListeners.clear()
    if (previous === undefined) delete globalThis.window
    else globalThis.window = previous
  })
  return {
    viewer, host, timeouts, release, originalDescriptors,
    reply(message) { for (const callback of viewer.callbacks.values()) callback(JSON.stringify(message)) },
  }
}

test('the original pixel viewer receives workbench tracking without a derived Viewer class', t => {
  const env = runtime(t)
  const commands = []
  env.viewer.events.addEventListener('ueCommand', event => commands.push(event.detail))
  assert.throws(() => env.viewer.sendMessage({ class: 'Camera', commandID: 'offline' }), /未就绪/)
  assert.equal(env.viewer.sent.length, 0)
  assert.equal(env.timeouts.size, 0)
  env.viewer.stream.dispatchEvent(new Event('dataChannelOpen'))
  const message = { class: 'Camera', function: 'getCameraFlyInfoLLH', commandID: 'query' }
  assert.equal(env.viewer.sendMessage(message), true)
  assert.deepEqual(env.viewer.sent, [message])
  assert.deepEqual(commands.map(command => command.sent), [false, true])
  assert.equal(env.timeouts.size, 1)
  env.reply({ ...message, class: 'Other' })
  assert.equal(env.timeouts.size, 1)
  env.reply({ ...message, success: true })
  assert.equal(env.timeouts.size, 0)
  env.viewer.dispose()
  assert.equal(env.viewer.disposed, 1)
  assert.equal(env.viewer.callbacks.size, 0)
  assert.equal(env.viewer.events, undefined)
  assert.equal(Object.hasOwn(env.viewer, 'sendMessage'), false)
  assert.equal(Object.hasOwn(env.viewer, 'dispose'), false)
  for (const event of ['dataChannelOpen', 'webRtcConnecting', 'dataChannelClose', 'webRtcDisconnected', 'webRtcFailed']) {
    assert.equal(getEventListeners(env.viewer.stream, event).length, 0)
  }
})

test('pixel channel close rejects outstanding RPCs and releases command timers', async t => {
  const env = runtime(t)
  env.viewer.stream.dispatchEvent(new Event('dataChannelOpen'))
  const pending = requestUE('Camera', 'getCameraFlyInfoLLH')
  assert.equal(env.timeouts.size, 1)
  env.viewer.stream.dispatchEvent(new Event('dataChannelClose'))
  await assert.rejects(pending, /已断开/)
  assert.equal(env.timeouts.size, 0)
  assert.throws(() => env.viewer.sendMessage({ class: 'Camera', commandID: 'offline' }), /未就绪/)
})

test('releasing workbench hooks restores original methods and preserves external subscriptions', async t => {
  const env = runtime(t)
  const received = []
  env.viewer.callbacks.set('external', raw => received.push(raw))
  env.viewer.stream.dispatchEvent(new Event('dataChannelOpen'))
  const pending = requestUE('Scene', 'getCurrentPawnType')
  env.release()
  env.release()
  await assert.rejects(pending, /已断开/)
  assert.equal(env.viewer.disposed, 0)
  assert.equal(env.timeouts.size, 0)
  assert.deepEqual(Object.getOwnPropertyDescriptors(env.viewer), env.originalDescriptors)
  assert.deepEqual(Array.from(env.viewer.callbacks.keys()), ['external'])
  env.reply({ success: true })
  assert.equal(received.length, 1)
})
