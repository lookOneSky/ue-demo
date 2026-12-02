import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  DEFAULT_PREDEFINE_COLORS,
  formatColorLabel,
  formatColorValue,
  inferColorFormat,
  parseColor,
  toColorObject,
  toColorTuple,
  toCssRgba,
} from '../src/utils/color.js'

test('parseColor handles tuples, objects, rgb/rgba strings, and hex formats', () => {
  assert.deepEqual(parseColor([0.2, 0.5, 0.8, 0.4]), { r: 0.2, g: 0.5, b: 0.8, a: 0.4 })
  assert.deepEqual(parseColor([1, 0, 0]), { r: 1, g: 0, b: 0, a: 1 })
  assert.deepEqual(parseColor({ r: 0.5, g: 0.25, b: 0.75 }), { r: 0.5, g: 0.25, b: 0.75, a: 1 })
  assert.deepEqual(parseColor({ r: 2, g: -1, b: 0.5, a: 1.5 }), { r: 1, g: 0, b: 0.5, a: 1 })
  assert.deepEqual(parseColor('rgba(255, 0, 128, 0.5)'), { r: 1, g: 0, b: 0.502, a: 0.5 })
  assert.deepEqual(parseColor('rgb(0, 255, 0)'), { r: 0, g: 1, b: 0, a: 1 })
  assert.deepEqual(parseColor('#00FF00'), { r: 0, g: 1, b: 0, a: 1 })
  assert.deepEqual(parseColor('#f0a8'), { r: 1, g: 0, b: 0.6667, a: 0.53 })
  assert.equal(parseColor(null), null)
  assert.equal(parseColor(''), null)
  assert.equal(parseColor('not-a-color'), null)
})

test('conversion helpers round-trip between UE 0-1 values and CSS strings', () => {
  assert.equal(toCssRgba([0.018, 0.16, 0.095, 1]), 'rgba(5, 41, 24, 1)')
  assert.equal(toCssRgba({ r: 1, g: 0.8, b: 0.5, a: 0.25 }, false), 'rgb(255, 204, 128)')
  assert.equal(toCssRgba(undefined), '')

  assert.deepEqual(toColorTuple('rgba(255, 0, 0, 0.5)'), [1, 0, 0, 0.5])
  assert.deepEqual(toColorTuple(null, [0, 1, 0, 1]), [0, 1, 0, 1])

  assert.deepEqual(toColorObject('#00ff80'), { r: 0, g: 1, b: 0.502, a: 1 })
  assert.deepEqual(toColorObject(undefined), { r: 1, g: 1, b: 1, a: 1 })
})

test('formatColorValue respects target format and showAlpha flag', () => {
  assert.deepEqual(formatColorValue('rgba(255, 0, 0, 0.5)', 'tuple', true), [1, 0, 0, 0.5])
  assert.deepEqual(formatColorValue('rgba(255, 0, 0, 0.5)', 'tuple', false), [1, 0, 0, 1])
  assert.deepEqual(formatColorValue('rgba(0, 255, 0, 0.4)', 'object', true), { r: 0, g: 1, b: 0, a: 0.4 })
  assert.deepEqual(formatColorValue('rgba(0, 255, 0, 0.4)', 'object', false), { r: 0, g: 1, b: 0, a: 1 })
  assert.equal(formatColorValue('rgba(0, 0, 255, 0.6)', 'css', true), 'rgba(0, 0, 255, 0.6)')
  assert.equal(formatColorValue('rgba(0, 0, 255, 0.6)', 'css', false), 'rgb(0, 0, 255)')
})

test('inferColorFormat and formatColorLabel behave predictably', () => {
  assert.equal(inferColorFormat([1, 0, 0, 1]), 'tuple')
  assert.equal(inferColorFormat({ r: 1, g: 0, b: 0, a: 1 }), 'object')
  assert.equal(inferColorFormat('rgba(255, 0, 0, 1)'), 'css')
  assert.equal(inferColorFormat(undefined, 'tuple'), 'tuple')

  assert.equal(formatColorLabel([1, 0, 0, 1]), '#FF0000')
  assert.equal(formatColorLabel([1, 0, 0, 0.5]), '#FF0000 · 50%')
  assert.equal(formatColorLabel([1, 0, 0, 0.5], false), '#FF0000')
  assert.equal(formatColorLabel(undefined), '未设置')
  assert.ok(DEFAULT_PREDEFINE_COLORS.length >= 6)
})
