import assert from 'node:assert/strict'
import { test } from 'node:test'
import { installCoverCoordinateConverter } from '../src/utils/pixelStreamingCover.js'
import {
  clampFloatingRect,
  createDefaultFloatingRect,
  moveFloatingRect,
  resizeFloatingRect,
} from '../src/utils/floatingViewport.js'

function createConverterFixture({ clientWidth, clientHeight, videoWidth, videoHeight }) {
  const parent = { clientWidth, clientHeight }
  const video = { videoWidth, videoHeight }
  const converter = {
    videoElementProvider: {
      getVideoParentElement: () => parent,
      getVideoElement: () => video,
    },
    setupNormalizeAndQuantize() {},
    normalizeAndQuantizeUnsigned(x, y) { return this.normalizeAndQuantizeUnsignedFunc(x, y) },
    unquantizeAndDenormalizeUnsigned(x, y) { return this.denormalizeAndUnquantizeUnsignedFunc(x, y) },
    normalizeAndQuantizeSigned(x, y) { return this.normalizeAndQuantizeSignedFunc(x, y) },
  }
  assert.equal(installCoverCoordinateConverter(converter), true)
  return { converter, parent, video }
}

test('cover coordinate converter maps cropped horizontal edges accurately when container is taller than video', () => {
  const { converter } = createConverterFixture({
    clientWidth: 800,
    clientHeight: 600,
    videoWidth: 1600,
    videoHeight: 600,
  })
  const leftEdge = converter.normalizeAndQuantizeUnsigned(0, 300)
  const center = converter.normalizeAndQuantizeUnsigned(400, 300)
  const rightEdge = converter.normalizeAndQuantizeUnsigned(800, 300)
  assert.equal(leftEdge.inRange, true)
  assert.equal(Math.round(leftEdge.x), 0.25 * 65536)
  assert.equal(Math.round(leftEdge.y), 0.5 * 65536)
  assert.equal(Math.round(center.x), 0.5 * 65536)
  assert.equal(Math.round(rightEdge.x), 0.75 * 65536)

  const roundTrip = converter.unquantizeAndDenormalizeUnsigned(leftEdge.x, leftEdge.y)
  assert.equal(Math.round(roundTrip.x), 0)
  assert.equal(Math.round(roundTrip.y), 300)

  const signed = converter.normalizeAndQuantizeSigned(400, 300)
  assert.equal(Math.round(signed.x), Math.round(0.5 * 32767))
  assert.equal(Math.round(signed.y), 32767)
})

test('cover coordinate converter maps cropped vertical edges accurately when container is wider than video', () => {
  const { converter } = createConverterFixture({
    clientWidth: 1600,
    clientHeight: 450,
    videoWidth: 1600,
    videoHeight: 900,
  })
  const topEdge = converter.normalizeAndQuantizeUnsigned(800, 0)
  const bottomEdge = converter.normalizeAndQuantizeUnsigned(800, 450)
  assert.equal(topEdge.inRange, true)
  assert.equal(Math.round(topEdge.x), 0.5 * 65536)
  assert.equal(Math.round(topEdge.y), 0.25 * 65536)
  assert.equal(Math.round(bottomEdge.y), 0.75 * 65536)

  const roundTrip = converter.unquantizeAndDenormalizeUnsigned(bottomEdge.x, bottomEdge.y)
  assert.equal(Math.round(roundTrip.x), 800)
  assert.equal(Math.round(roundTrip.y), 450)
})

test('cover coordinate converter maps 1:1 when stream resolution matches viewport aspect ratio', () => {
  const { converter } = createConverterFixture({
    clientWidth: 1280,
    clientHeight: 720,
    videoWidth: 1280,
    videoHeight: 720,
  })
  const topLeft = converter.normalizeAndQuantizeUnsigned(0, 0)
  const bottomRight = converter.normalizeAndQuantizeUnsigned(1280, 720)
  assert.deepEqual(topLeft, { inRange: true, x: 0, y: 0 })
  assert.deepEqual(bottomRight, { inRange: true, x: 65536, y: 65536 })
  assert.equal(converter.normalizeAndQuantizeUnsigned(-10, 100).inRange, false)
})

test('floating viewport defaults centered and stays reachable when moved or resized', () => {
  const initial = createDefaultFloatingRect(1440, 900)
  assert.ok(initial.width >= 360 && initial.width <= 1180)
  assert.ok(initial.height >= 260 && initial.height <= 760)
  assert.equal(initial.left, Math.round((1440 - initial.width) / 2))
  assert.equal(initial.top, Math.round((900 - initial.height) / 2))

  const draggedFarUp = moveFloatingRect(initial, -5000, -5000, 1440, 900)
  assert.equal(draggedFarUp.top, 0)
  assert.equal(draggedFarUp.left + draggedFarUp.width, 120)

  const draggedFarDown = moveFloatingRect(initial, 5000, 5000, 1440, 900)
  assert.equal(draggedFarDown.top, 900 - 48)
  assert.equal(draggedFarDown.left, 1440 - 120)
})

test('floating viewport resizes from all edges while anchoring the opposite edge and enforcing minimum size', () => {
  const start = { left: 200, top: 150, width: 600, height: 400 }

  const resizedSE = resizeFloatingRect(start, 'se', 120, 80, 1440, 900)
  assert.deepEqual(resizedSE, { left: 200, top: 150, width: 720, height: 480 })

  const resizedNW = resizeFloatingRect(start, 'nw', -50, -40, 1440, 900)
  assert.deepEqual(resizedNW, { left: 150, top: 110, width: 650, height: 440 })

  const shrunkNW = resizeFloatingRect(start, 'nw', 500, 500, 1440, 900)
  assert.equal(shrunkNW.width, 360)
  assert.equal(shrunkNW.height, 260)
  assert.equal(shrunkNW.left + shrunkNW.width, start.left + start.width)
  assert.equal(shrunkNW.top + shrunkNW.height, start.top + start.height)

  const clampedSmallWindow = clampFloatingRect(start, 500, 420)
  assert.ok(clampedSmallWindow.width <= 500)
  assert.ok(clampedSmallWindow.height <= 420)
})
