import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'

const source = readFileSync(new URL('../integration/wasm/das-demo-input.js', import.meta.url), 'utf8')

function runtime() {
  class Node {
    constructor(parent) { this.parent = parent }
    contains(target) { for (let node = target; node; node = node.parent) if (node === this) return true; return false }
  }
  const listeners = []
  const window = {
    addEventListener(type, listener, options) {
      const capture = typeof options === 'boolean' ? options : Boolean(options?.capture)
      if (!listeners.some(entry => entry.type === type && entry.listener === listener && entry.capture === capture)) listeners.push({ type, listener, capture })
    },
    removeEventListener(type, listener, options) {
      const capture = typeof options === 'boolean' ? options : Boolean(options?.capture)
      const index = listeners.findIndex(entry => entry.type === type && entry.listener === listener && entry.capture === capture)
      if (index !== -1) listeners.splice(index, 1)
    },
  }
  const add = window.addEventListener
  const remove = window.removeEventListener
  const host = new Node()
  const canvas = new Node(host)
  const input = new Node(host)
  const outside = new Node()
  const delivered = []
  function keyEventHandlerFunc(event) { delivered.push({ type: event.type, code: event.code, receiver: this }) }
  runInNewContext(source, { window, Node })
  window.addEventListener('keydown', keyEventHandlerFunc, true)
  window.addEventListener('keyup', keyEventHandlerFunc, { capture: true })
  function emit(type, target, code = 'KeyW') {
    for (const entry of listeners.filter(entry => entry.type === type)) entry.listener.call(window, { type, target, code })
  }
  function emitMouse(type, target, button = 2) {
    const event = {
      type,
      target,
      button,
      defaultPrevented: false,
      preventDefault() { this.defaultPrevented = true },
    }
    for (const entry of listeners.filter(entry => entry.type === type)) entry.listener.call(window, event)
    return event
  }
  return { window, listeners, host, canvas, input, outside, delivered, emit, emitMouse, keyEventHandlerFunc, add, remove }
}

test('UE keys keep their receiver before mount and while canvas is focused', () => {
  const env = runtime()
  env.emit('keydown', env.outside)
  env.window.dasDemoInput.setHost(env.host, env.canvas)
  env.emit('keyup', env.canvas)
  env.emit('keydown', env.canvas)
  assert.equal(env.delivered.length, 3)
  assert.ok(env.delivered.every(event => event.receiver === env.window))
})

test('workbench keyboard events reach ordinary UI listeners without entering UE', () => {
  const env = runtime()
  let inputEvents = 0
  env.window.addEventListener('keydown', () => inputEvents++, true)
  env.window.dasDemoInput.setHost(env.host, env.canvas)
  env.emit('keydown', env.input)
  env.emit('keyup', env.input)
  assert.equal(env.delivered.length, 0)
  assert.equal(inputEvents, 1)
})

test('the anonymous JSEvents wrapper registered by the real UE glue is gated', () => {
  const env = runtime()
  env.window.removeEventListener('keydown', env.keyEventHandlerFunc, true)
  const JSEvents = { inEventHandler: 0, runDeferredCalls() {} }
  const eventHandler = { handlerFunc: env.keyEventHandlerFunc }
  eventHandler.eventListenerFunc = function(event) {
    ++JSEvents.inEventHandler
    JSEvents.currentEventHandler = eventHandler
    JSEvents.runDeferredCalls()
    eventHandler.handlerFunc(event)
    JSEvents.runDeferredCalls()
    --JSEvents.inEventHandler
  }
  assert.equal(eventHandler.eventListenerFunc.name, '')
  env.window.addEventListener('keydown', eventHandler.eventListenerFunc, true)
  env.window.dasDemoInput.setHost(env.host, env.canvas)
  env.emit('keydown', env.input)
  assert.equal(env.delivered.length, 0)
  assert.equal(JSEvents.currentEventHandler, undefined)
  env.emit('keydown', env.canvas)
  assert.equal(env.delivered.length, 1)
  assert.equal(JSEvents.inEventHandler, 0)
  env.window.removeEventListener('keydown', eventHandler.eventListenerFunc, true)
  env.emit('keydown', env.canvas)
  assert.equal(env.delivered.length, 1)
})

test('a key pressed in the game is released even after focus enters a form', () => {
  const env = runtime()
  env.window.dasDemoInput.setHost(env.host, env.canvas)
  env.emit('keydown', env.canvas)
  env.emit('keyup', env.input)
  env.emit('keyup', env.input)
  assert.deepEqual(env.delivered.map(event => event.type), ['keydown', 'keyup'])
})

test('removal works with the original callback and equivalent capture options', () => {
  const env = runtime()
  env.window.addEventListener('keydown', env.keyEventHandlerFunc, { capture: true })
  env.window.removeEventListener('keydown', env.keyEventHandlerFunc, { capture: true })
  env.emit('keydown', env.canvas)
  assert.equal(env.delivered.length, 0)
})

test('unmount permits game input and disposal restores original registration methods', () => {
  const env = runtime()
  env.window.dasDemoInput.setHost(env.host, env.canvas)
  env.window.dasDemoInput.clearHost()
  env.emit('keydown', env.input)
  env.window.dasDemoInput.dispose()
  assert.equal(env.window.addEventListener, env.add)
  assert.equal(env.window.removeEventListener, env.remove)
  assert.equal(env.window.dasDemoInput, undefined)
  env.window.removeEventListener('keydown', env.keyEventHandlerFunc, true)
  env.emit('keydown', env.canvas)
  assert.equal(env.delivered.length, 1)
  assert.deepEqual(env.listeners.map(entry => entry.type), ['keyup'])
})

test('contextmenu is prevented on the UE canvas and after dragging off canvas, while workbench UI keeps its menu', () => {
  const env = runtime()
  assert.equal(env.emitMouse('contextmenu', env.canvas).defaultPrevented, false)
  env.window.dasDemoInput.setHost(env.host, env.canvas)

  assert.equal(env.emitMouse('contextmenu', env.canvas).defaultPrevented, true)
  assert.equal(env.emitMouse('contextmenu', env.input).defaultPrevented, false)
  assert.equal(env.emitMouse('contextmenu', env.outside).defaultPrevented, false)

  // Right-button drag starting on canvas and released over workbench UI still suppresses the trailing contextmenu.
  env.emitMouse('mousedown', env.canvas, 2)
  env.emitMouse('mouseup', env.input, 2)
  assert.equal(env.emitMouse('contextmenu', env.input).defaultPrevented, true)

  // A subsequent right-click directly on workbench UI is not suppressed.
  env.emitMouse('mousedown', env.input, 2)
  env.emitMouse('mouseup', env.input, 2)
  assert.equal(env.emitMouse('contextmenu', env.input).defaultPrevented, false)

  env.window.dasDemoInput.clearHost()
  assert.equal(env.emitMouse('contextmenu', env.canvas).defaultPrevented, false)
})
