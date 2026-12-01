import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ref, watch } from 'vue'
import EmbedViewer from '../src/components/lib/EmbedViewer.js'
import { Camera } from '../src/components/lib/Scene/Camera.js'
import { observeViewer } from '../src/utils/viewerWorkbench.js'
import { requestUE, onUEEvent } from '../src/utils/demoRpc.js'
import { singletonListeners } from '../src/utils/DasViewerListeners.js'

function runtime(t, { installed = true, synchronous = false, workbench = true } = {}) {
  const intervals = new Map()
  const timeouts = new Map()
  let nextTimer = 0
  const host = {
    setInterval(fn) { const id = ++nextTimer; intervals.set(id, fn); return id },
    clearInterval(id) { intervals.delete(id) },
    setTimeout(fn) { const id = ++nextTimer; timeouts.set(id, fn); return id },
    clearTimeout(id) { timeouts.delete(id) },
  }
  function transport() {
    const sent = []
    const native = {
      onmessage(raw) {
        sent.push(raw)
        if (synchronous && raw.startsWith('{')) {
          reply({ ...JSON.parse(raw), success: true, locationLLH: [108, 22, 30] })
        }
      },
    }
    const descriptors = Object.getOwnPropertyDescriptors(native)
    function reply(message) { host.viewer.onMessage(typeof message === 'string' ? message : JSON.stringify(message)) }
    return { native, sent, reply, descriptors }
  }
  const first = transport()
  if (installed) host.ue = { daswebbridge: first.native }
  const previous = globalThis.window
  globalThis.window = host
  singletonListeners.clear()
  const viewer = new EmbedViewer({ host })
  host.viewer = viewer
  const release = workbench ? observeViewer(viewer, { host }) : () => {}
  const lifecycle = []
  viewer.events.addEventListener('connect', () => lifecycle.push(['connect', viewer.ready]))
  viewer.events.addEventListener('disconnect', () => lifecycle.push(['disconnect', viewer.ready]))
  viewer.events.addEventListener('dispose', () => lifecycle.push(['dispose', viewer.ready]))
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
    host, viewer, first, lifecycle, intervals, timeouts, transport, stop,
    poll() { for (const tick of intervals.values()) tick() },
  }
}

test('the original EmbedViewer waits for a callable bridge and preserves the native bridge', t => {
  const env = runtime(t, { installed: false, workbench: false })
  assert.ok(env.viewer instanceof EmbedViewer)
  assert.equal(env.viewer.ready, false)
  assert.equal(env.viewer.sendMessage({ class: 'Scene' }), false)
  env.host.ue = { daswebbridge: { onmessage: true } }
  env.poll()
  assert.equal(env.viewer.ready, false)
  env.host.ue.daswebbridge = env.first.native
  env.poll()
  assert.equal(env.viewer.ready, true)
  assert.deepEqual(env.lifecycle, [['connect', true]])
  env.poll()
  assert.equal(env.lifecycle.length, 1)
  assert.deepEqual(Object.getOwnPropertyDescriptors(env.first.native), env.first.descriptors)
})

test('adapter preserves the original send return value and chunkSize argument', t => {
  const env = runtime(t, { workbench: false })
  const message = { text: 'abcdefghijk' }
  assert.equal(env.viewer.sendMessage(message, 10), undefined)
  assert.deepEqual(env.first.sent, ['BEGIN{"text":"a', 'bcdefghijk', '"}END'])
})

test('observed EmbedViewer sends RPCs and receives UE pushed events', async t => {
  const env = runtime(t)
  const commands = []
  env.viewer.events.addEventListener('ueCommand', event => commands.push(event.detail))
  const pending = requestUE('Camera', 'getCameraFlyInfoLLH')
  const message = JSON.parse(env.first.sent[0])
  env.first.reply({ ...message, class: 'Other', value: 'ignored' })
  assert.equal(env.timeouts.size, 1)
  env.first.reply({ ...message, success: true, locationLLH: [108, 22, 30] })
  assert.deepEqual((await pending).locationLLH, [108, 22, 30])
  assert.deepEqual(commands.map(command => command.sent), [true])
  assert.equal(env.timeouts.size, 0)
  const received = []
  const unsubscribe = onUEEvent('Scene', 'loaded', value => received.push(value.name))
  env.first.reply({ class: 'Scene', function: 'emitMessage', messageName: 'loaded', message: '{"name":"南宁"}' })
  unsubscribe()
  assert.deepEqual(received, ['南宁'])
})

test('synchronous replies arrive after SDK command callbacks and workbench logs are registered', async t => {
  t.mock.method(console, 'log', () => {})
  const env = runtime(t, { synchronous: true })
  const order = []
  env.viewer.events.addEventListener('ueCommand', () => order.push('command'))
  env.viewer.addResponseEventListener('ApiDemoPanel', () => order.push('response'))
  assert.deepEqual((await Camera.getCameraFlyInfoLLH()).locationLLH, [108, 22, 30])
  assert.deepEqual(order, ['command', 'response'])
  assert.equal(env.timeouts.size, 0)
})

test('bridge loss rejects pending RPCs and blocks sends before the next poll', async t => {
  const env = runtime(t)
  const pending = requestUE('Camera', 'getCameraFlyInfoLLH')
  delete env.host.ue.daswebbridge
  assert.equal(env.viewer.ready, false)
  assert.throws(() => env.viewer.sendMessage({ class: 'Scene', commandID: 'offline' }), /未就绪/)
  env.poll()
  await assert.rejects(pending, /已断开/)
  assert.equal(env.first.sent.length, 1)
  assert.equal(env.timeouts.size, 0)
  assert.deepEqual(env.lifecycle, [['disconnect', false]])
  env.host.ue.daswebbridge = env.first.native
  env.poll()
  const retried = requestUE('Camera', 'getCameraFlyInfoLLH')
  env.first.reply({ ...JSON.parse(env.first.sent.at(-1)), success: true })
  assert.equal((await retried).success, true)
})

test('bridge object or onmessage replacement creates a new connection and preserves SDK listeners', async t => {
  t.mock.method(console, 'log', () => {})
  const env = runtime(t, { synchronous: true })
  await Camera.getCameraFlyInfoLLH()
  const second = env.transport()
  env.host.ue.daswebbridge = second.native
  assert.equal(env.viewer.ready, false)
  env.poll()
  assert.equal(env.viewer.ready, false)
  assert.deepEqual(env.lifecycle, [['disconnect', false]])
  assert.throws(() => env.viewer.sendMessage({ class: 'Scene', commandID: 'between-sessions' }), /未就绪/)
  await Promise.resolve()
  assert.deepEqual(env.lifecycle, [['disconnect', false], ['connect', true]])
  assert.deepEqual((await Camera.getCameraFlyInfoLLH()).locationLLH, [108, 22, 30])
  const replacement = second.native.onmessage.bind(second.native)
  second.native.onmessage = replacement
  env.poll()
  assert.equal(env.viewer.ready, false)
  assert.deepEqual(env.lifecycle.at(-1), ['disconnect', false])
  await Promise.resolve()
  assert.deepEqual(env.lifecycle.slice(-2), [['disconnect', false], ['connect', true]])
  assert.deepEqual((await Camera.getCameraFlyInfoLLH()).locationLLH, [108, 22, 30])
})

test('Vue session watchers observe the disconnected state before a replacement bridge reconnects', async t => {
  const env = runtime(t)
  const ready = ref(env.viewer.ready)
  const observed = []
  t.after(watch(ready, value => observed.push(value)))
  for (const name of ['connect', 'disconnect']) {
    env.viewer.events.addEventListener(name, () => { ready.value = env.viewer.ready })
  }
  env.host.ue.daswebbridge = env.transport().native
  env.poll()
  assert.equal(ready.value, false)
  await Promise.resolve()
  await Promise.resolve()
  assert.deepEqual(observed, [false, true])
})

test('queued replies from a replaced connection or a replaced panel are discarded', async t => {
  const env = runtime(t, { synchronous: true })
  const received = []
  env.viewer.addResponseEventListener('ApiDemoPanel', raw => received.push(JSON.parse(raw).function))
  env.viewer.sendMessage({ class: 'Scene', function: 'oldConnection' })
  env.host.ue.daswebbridge = env.transport().native
  env.poll()
  assert.equal(env.viewer.ready, false)
  await Promise.resolve()
  assert.equal(env.viewer.ready, true)
  assert.deepEqual(received, [])
  env.viewer.sendMessage({ class: 'Scene', function: 'oldPanel' })
  env.viewer.removeResponseEventListener('ApiDemoPanel')
  env.viewer.addResponseEventListener('ApiDemoPanel', raw => received.push(JSON.parse(raw).function))
  await Promise.resolve()
  assert.deepEqual(received, [])
  env.viewer.sendMessage({ class: 'Scene', function: 'newPanel' })
  await Promise.resolve()
  assert.deepEqual(received, ['newPanel'])
})

test('disposing between replacement disconnect and queued reconnect keeps the bridge closed', async t => {
  const env = runtime(t)
  env.host.ue.daswebbridge = env.transport().native
  env.poll()
  env.stop()
  await Promise.resolve()
  assert.equal(env.viewer.ready, false)
  assert.equal(env.intervals.size, 0)
  assert.deepEqual(env.lifecycle, [['disconnect', false], ['dispose', false]])
})

test('dispose releases timers and pending work once and discards queued replies', async t => {
  const env = runtime(t, { synchronous: true })
  const received = []
  env.viewer.addResponseEventListener('ApiDemoPanel', raw => received.push(raw))
  const pending = requestUE('Scene', 'query')
  env.stop()
  env.stop()
  await assert.rejects(pending, /已断开/)
  await Promise.resolve()
  assert.equal(env.viewer.ready, false)
  assert.equal(env.viewer.sendMessage({ class: 'Scene' }), false)
  assert.equal(env.intervals.size, 0)
  assert.equal(env.timeouts.size, 0)
  assert.equal(env.viewer.responseCallbackMap.size, 0)
  assert.deepEqual(env.lifecycle, [['disconnect', false], ['dispose', false]])
  assert.deepEqual(received, [])
  assert.deepEqual(Object.getOwnPropertyDescriptors(env.first.native), env.first.descriptors)
})
