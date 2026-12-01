import assert from 'node:assert/strict'
import { getEventListeners } from 'node:events'
import { test } from 'node:test'
import { createViewerJsonChannel, createPixelStreamingJsonChannel, createWasmJsonBridge } from '../src/utils/DasWebAssembly.js'

function createHost(pixelStreaming = false) {
  const listeners = new Map()
  const sent = []
  const responses = {
    addResponseEventListener: (key, callback) => listeners.set(key, callback),
    removeResponseEventListener: key => listeners.delete(key),
  }
  const viewer = {
    ...responses,
    events: new EventTarget(),
    sendMessage: message => { sent.push(message); return true },
  }
  if (pixelStreaming) {
    viewer.stream = Object.assign(new EventTarget(), responses, {
      emitUIInteraction: () => { throw new Error('JSON messages must use viewer.sendMessage') },
    })
  }
  function reply(message) {
    const raw = typeof message === 'string' ? message : JSON.stringify(message)
    for (const callback of [...listeners.values()]) callback(raw)
  }
  return { viewer, sent, listeners, reply }
}

function response(messageName, message) {
  return { class: 'CustomMessage', function: 'emitMessage', messageName: 'DasWebAssembly.' + messageName, message }
}

test('a viewer without stream sends Chinese JSON and isolates custom-message responses', () => {
  const host = createHost()
  const channel = createViewerJsonChannel(host.viewer)
  const received = []
  const stop = channel.subscribe((name, json) => received.push({ name, json }))
  const json = JSON.stringify({ 文本: '你好，南宁 🌳' })
  assert.equal(channel.sendJsonMessage('问候', json), true)
  assert.deepEqual(host.sent[0].param, { messageName: 'DasWebAssembly.问候', message: json })
  assert.equal(host.sent[0].class, 'CustomMessage')
  assert.equal(host.sent[0].function, 'MessageFromWeb')
  assert.equal(typeof host.sent[0].commandID, 'string')
  host.reply({ ...response('回复', json), class: 'Scene' })
  host.reply({ ...response('回复', json), function: 'MessageFromWeb' })
  host.reply({ ...response('回复', json), messageName: 'Other.回复' })
  host.reply(response('', json))
  host.reply(response('回复', 'not JSON'))
  host.reply(response('回复', json))
  assert.deepEqual(received, [{ name: '回复', json }])
  assert.equal(channel.sendJsonMessage('', json), false)
  assert.equal(channel.sendJsonMessage('坏\0名称', json), false)
  assert.equal(channel.sendJsonMessage('问候', 'not JSON'), false)
  assert.equal(host.sent.length, 1)
  stop()
})

test('only Pixel Streaming applies the uint16 serialized-message limit', () => {
  assert.equal(createPixelStreamingJsonChannel, createViewerJsonChannel)
  const pixel = createHost(true)
  const pixelChannel = createPixelStreamingJsonChannel(pixel.viewer)
  assert.equal(pixelChannel.sendJsonMessage('大小', JSON.stringify('')), true)
  const overhead = JSON.stringify(pixel.sent[0]).length
  const atLimit = JSON.stringify('中'.repeat(0xffff - overhead))
  assert.equal(pixelChannel.sendJsonMessage('大小', atLimit), true)
  assert.equal(JSON.stringify(pixel.sent[1]).length, 0xffff)
  assert.equal(pixelChannel.sendJsonMessage('大小', JSON.stringify('中'.repeat(0x10000 - overhead))), false)
  assert.equal(pixel.sent.length, 2)
  const local = createHost()
  assert.equal(createViewerJsonChannel(local.viewer).sendJsonMessage('大小', JSON.stringify('中'.repeat(70000))), true)
  assert.ok(JSON.stringify(local.sent[0]).length > 0xffff)
})

test('fragmented responses reset on local lifecycle events and subscriptions clean up independently', () => {
  const host = createHost()
  const channel = createViewerJsonChannel(host.viewer)
  const received = []
  const other = []
  const stop = channel.subscribe((name, json) => received.push([name, json]))
  const stopOther = channel.subscribe(name => other.push(name))
  const raw = JSON.stringify(response('分片', '{"中文":"完成"}'))
  host.reply('BEGIN' + raw.slice(0, 30))
  host.reply(raw.slice(30) + 'END')
  assert.deepEqual(received, [['分片', '{"中文":"完成"}']])
  for (const event of ['disconnect', 'dispose']) {
    host.reply('BEGIN' + raw.slice(0, 30))
    host.viewer.events.dispatchEvent(new Event(event))
    host.reply(response(event, '{}'))
  }
  assert.deepEqual(received.map(([name]) => name), ['分片', 'disconnect', 'dispose'])
  stop()
  host.reply(response('保留订阅', '{}'))
  assert.equal(received.length, 3)
  assert.equal(other.at(-1), '保留订阅')
  assert.equal(host.listeners.size, 1)
  stopOther()
  assert.equal(host.listeners.size, 0)
  assert.equal(getEventListeners(host.viewer.events, 'disconnect').length, 0)
  assert.equal(getEventListeners(host.viewer.events, 'dispose').length, 0)
})

test('Pixel Streaming reconnect clears incomplete fragments and removes its event listener', () => {
  const host = createHost(true)
  const names = []
  const stop = createViewerJsonChannel(host.viewer).subscribe(name => names.push(name))
  host.reply('BEGIN{"class":"CustomMessage"')
  host.viewer.stream.dispatchEvent(new Event('webRtcDisconnected'))
  host.reply(response('重连', '{}'))
  assert.deepEqual(names, ['重连'])
  stop()
  assert.equal(host.listeners.size, 0)
  assert.equal(getEventListeners(host.viewer.stream, 'webRtcDisconnected').length, 0)
})

test('the optional Wasm bridge exchanges UTF-8 JSON and releases incoming memory', () => {
  const host = createHost()
  const bridge = createWasmJsonBridge(createViewerJsonChannel(host.viewer))
  const memory = new WebAssembly.Memory({ initial: 1 })
  const decoder = new TextDecoder()
  const received = []
  const freed = []
  bridge.attach({ exports: {
    memory,
    das_pixel_alloc(size) { memory.grow(1); return 1024 },
    das_pixel_free(pointer, size) { freed.push({ pointer, size }) },
    das_pixel_on_json_message(namePointer, nameLength, jsonPointer, jsonLength) {
      const name = decoder.decode(new Uint8Array(memory.buffer, namePointer, nameLength))
      const json = decoder.decode(new Uint8Array(memory.buffer, jsonPointer, jsonLength))
      received.push({ name, json })
    },
  } })
  const encoder = new TextEncoder()
  const name = encoder.encode('模块问候')
  const json = encoder.encode('{"文本":"来自模块 🌳"}')
  const bytes = new Uint8Array(memory.buffer)
  bytes.set(name, 32)
  bytes.set(json, 32 + name.length)
  assert.equal(bridge.imports.das_pixel.send_json_message(32, name.length, 32 + name.length, json.length), 1)
  assert.equal(host.sent[0].param.message, decoder.decode(json))
  host.reply(response('模块回复', '{"文本":"来自 UE"}'))
  assert.deepEqual(received, [{ name: '模块回复', json: '{"文本":"来自 UE"}' }])
  assert.deepEqual(freed, [{ pointer: 1024, size: encoder.encode('模块回复{"文本":"来自 UE"}').length }])
  bridge.dispose()
  assert.equal(host.listeners.size, 0)
  assert.equal(bridge.imports.das_pixel.send_json_message(32, name.length, 32 + name.length, json.length), 0)
})
