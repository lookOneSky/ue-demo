import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mountWasmCanvas } from '../src/utils/DasWasmCanvas.js'

class Element {
  constructor(document, name) {
    this.ownerDocument = document
    this.name = name
    this.parentNode = null
    this.children = []
    this.attributes = new Map()
    this.listeners = new Map()
    this.width = 1920
    this.height = 1080
    this.style = {
      setProperty: (property, value, priority) => {
        this.attributes.set('style', `${this.getAttribute('style') || ''}${property}:${value}!${priority};`)
      },
    }
  }

  get nextSibling() {
    return this.parentNode?.children[this.parentNode.children.indexOf(this) + 1] || null
  }

  contains(element) {
    for (let node = element; node; node = node.parentNode) if (node === this) return true
    return false
  }

  appendChild(element) {
    return this.insertBefore(element, null)
  }

  insertBefore(element, before) {
    if (before === element) return element
    element.remove()
    const index = before === null ? this.children.length : this.children.indexOf(before)
    assert.notEqual(index, -1)
    this.children.splice(index, 0, element)
    element.parentNode = this
    return element
  }

  remove() {
    if (!this.parentNode) return
    this.parentNode.children.splice(this.parentNode.children.indexOf(this), 1)
    this.parentNode = null
  }

  getAttribute(name) { return this.attributes.get(name) ?? null }
  setAttribute(name, value) { this.attributes.set(name, value) }
  removeAttribute(name) { this.attributes.delete(name) }

  addEventListener(type, listener) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set())
    this.listeners.get(type).add(listener)
  }

  removeEventListener(type, listener) {
    this.listeners.get(type)?.delete(listener)
  }

  dispatchContextMenu() {
    const event = { defaultPrevented: false, preventDefault() { this.defaultPrevented = true } }
    for (const listener of this.listeners.get('contextmenu') || []) listener(event)
    return event
  }
}

function fixture() {
  const document = {}
  return {
    parent: new Element(document, 'loader'),
    container: new Element(document, 'viewport'),
    canvas: new Element(document, 'canvas'),
    sibling: new Element(document, 'loader-overlay'),
  }
}

test('mounting the UE canvas restores its exact position and inline style without resizing its backing store', () => {
  const { parent, container, canvas, sibling } = fixture()
  const style = 'position: fixed; width: 73vw !important; height: 42vh;'
  canvas.setAttribute('style', style)
  parent.appendChild(canvas)
  parent.appendChild(sibling)
  const restore = mountWasmCanvas(container, canvas)
  assert.equal(canvas.parentNode, container)
  assert.match(canvas.getAttribute('style'), /position:relative!important/)
  assert.equal(canvas.width, 1920)
  assert.equal(canvas.height, 1080)
  restore()
  assert.deepEqual(parent.children, [canvas, sibling])
  assert.equal(canvas.getAttribute('style'), style)
  restore()
  assert.deepEqual(parent.children, [canvas, sibling])
})

test('a canvas already in the viewport keeps its sibling order and absent style attribute', () => {
  const { container, canvas, sibling } = fixture()
  container.appendChild(canvas)
  container.appendChild(sibling)
  const restore = mountWasmCanvas(container, canvas)
  assert.deepEqual(container.children, [canvas, sibling])
  restore()
  assert.deepEqual(container.children, [canvas, sibling])
  assert.equal(canvas.getAttribute('style'), null)
})

test('restoration handles a removed sibling and a detached original canvas', () => {
  const { parent, container, canvas, sibling } = fixture()
  parent.appendChild(canvas)
  parent.appendChild(sibling)
  const restore = mountWasmCanvas(container, canvas)
  sibling.remove()
  restore()
  assert.deepEqual(parent.children, [canvas])
  canvas.remove()
  const restoreDetached = mountWasmCanvas(container, canvas)
  restoreDetached()
  assert.equal(canvas.parentNode, null)
})

test('mounting rejects cross-document canvases and ancestor cycles before changing the DOM', () => {
  const { parent, container, canvas } = fixture()
  parent.appendChild(canvas)
  const foreign = new Element({}, 'foreign-viewport')
  assert.throws(() => mountWasmCanvas(foreign, canvas), /同一页面/)
  assert.equal(canvas.parentNode, parent)
  canvas.appendChild(container)
  assert.throws(() => mountWasmCanvas(container, canvas), /不能包含视口/)
  assert.equal(canvas.parentNode, parent)
  assert.equal(canvas.getAttribute('style'), null)
})

test('mounting suppresses contextmenu on the viewport and canvas until restored', () => {
  const { parent, container, canvas } = fixture()
  parent.appendChild(canvas)
  const restore = mountWasmCanvas(container, canvas)
  assert.equal(canvas.dispatchContextMenu().defaultPrevented, true)
  assert.equal(container.dispatchContextMenu().defaultPrevented, true)
  restore()
  assert.equal(canvas.dispatchContextMenu().defaultPrevented, false)
  assert.equal(container.dispatchContextMenu().defaultPrevented, false)
})
