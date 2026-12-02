/**
 * @typedef {[number, number, number, number]} ColorTuple
 * @typedef {{ r: number, g: number, b: number, a: number }} ColorObject
 * @typedef {ColorTuple | ColorObject | { r: number, g: number, b: number, a?: number } | string} ColorValue
 * @typedef {'tuple' | 'object' | 'css'} ColorFormat
 */

export const DEFAULT_PREDEFINE_COLORS = [
  'rgba(255, 255, 255, 1)',
  'rgba(128, 128, 128, 1)',
  'rgba(0, 0, 0, 1)',
  'rgba(255, 59, 48, 1)',
  'rgba(255, 149, 0, 1)',
  'rgba(255, 204, 0, 1)',
  'rgba(52, 199, 89, 1)',
  'rgba(0, 199, 190, 1)',
  'rgba(36, 92, 219, 1)',
  'rgba(175, 82, 222, 1)',
]

function clamp01(value, fallback = 0) {
  const num = Number(value)
  if (!Number.isFinite(num)) return fallback
  return Math.min(1, Math.max(0, num))
}

function roundChannel(value) {
  return Math.round(clamp01(value) * 10000) / 10000
}

function roundAlpha(value) {
  return Math.round(clamp01(value, 1) * 100) / 100
}

/**
 * 将任意受支持的颜色值解析为归一化 0~1 的 RGBA 对象。
 * 支持 [r, g, b, a?]、{ r, g, b, a? }、rgba()/rgb()、#RGB/#RGBA/#RRGGBB/#RRGGBBAA。
 * @param {ColorValue | null | undefined} value
 * @returns {ColorObject | null}
 */
export function parseColor(value) {
  if (value == null || value === '') return null

  if (Array.isArray(value)) {
    if (value.length < 3) return null
    return {
      r: clamp01(value[0]),
      g: clamp01(value[1]),
      b: clamp01(value[2]),
      a: value.length >= 4 ? clamp01(value[3], 1) : 1,
    }
  }

  if (typeof value === 'object') {
    if (!('r' in value) || !('g' in value) || !('b' in value)) return null
    return {
      r: clamp01(value.r),
      g: clamp01(value.g),
      b: clamp01(value.b),
      a: 'a' in value && value.a !== undefined ? clamp01(value.a, 1) : 1,
    }
  }

  if (typeof value !== 'string') return null
  const text = value.trim()
  if (!text) return null

  const rgbMatch = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/i.exec(text)
  if (rgbMatch) {
    return {
      r: roundChannel(Number(rgbMatch[1]) / 255),
      g: roundChannel(Number(rgbMatch[2]) / 255),
      b: roundChannel(Number(rgbMatch[3]) / 255),
      a: rgbMatch[4] !== undefined ? roundAlpha(Number(rgbMatch[4])) : 1,
    }
  }

  const hexLong = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})?$/i.exec(text)
  if (hexLong) {
    return {
      r: roundChannel(parseInt(hexLong[1], 16) / 255),
      g: roundChannel(parseInt(hexLong[2], 16) / 255),
      b: roundChannel(parseInt(hexLong[3], 16) / 255),
      a: hexLong[4] ? roundAlpha(parseInt(hexLong[4], 16) / 255) : 1,
    }
  }

  const hexShort = /^#?([a-f\d])([a-f\d])([a-f\d])([a-f\d])?$/i.exec(text)
  if (hexShort) {
    return {
      r: roundChannel(parseInt(hexShort[1] + hexShort[1], 16) / 255),
      g: roundChannel(parseInt(hexShort[2] + hexShort[2], 16) / 255),
      b: roundChannel(parseInt(hexShort[3] + hexShort[3], 16) / 255),
      a: hexShort[4] ? roundAlpha(parseInt(hexShort[4] + hexShort[4], 16) / 255) : 1,
    }
  }

  return null
}

/**
 * 推断目标输出格式。
 * @param {ColorValue | null | undefined} value
 * @param {ColorFormat} [explicitFormat]
 * @returns {ColorFormat}
 */
export function inferColorFormat(value, explicitFormat) {
  if (explicitFormat) return explicitFormat
  if (Array.isArray(value)) return 'tuple'
  if (value && typeof value === 'object') return 'object'
  return 'css'
}

/**
 * 转换为归一化 0~1 RGBA 数组 [r, g, b, a]。
 * @param {ColorValue | null | undefined} value
 * @param {ColorTuple} [fallback=[1, 1, 1, 1]]
 * @returns {ColorTuple}
 */
export function toColorTuple(value, fallback = [1, 1, 1, 1]) {
  const parsed = parseColor(value)
  if (!parsed) return [...fallback]
  return [parsed.r, parsed.g, parsed.b, parsed.a]
}

/**
 * 转换为归一化 0~1 RGBA 对象 { r, g, b, a }。
 * @param {ColorValue | null | undefined} value
 * @param {ColorObject} [fallback={ r: 1, g: 1, b: 1, a: 1 }]
 * @returns {ColorObject}
 */
export function toColorObject(value, fallback = { r: 1, g: 1, b: 1, a: 1 }) {
  const parsed = parseColor(value)
  if (!parsed) return { ...fallback }
  return { r: parsed.r, g: parsed.g, b: parsed.b, a: parsed.a }
}

/**
 * 转换为 Element Plus 取色板使用的 rgb()/rgba() CSS 字符串。
 * @param {ColorValue | null | undefined} value
 * @param {boolean} [showAlpha=true]
 * @returns {string}
 */
export function toCssRgba(value, showAlpha = true) {
  const parsed = parseColor(value)
  if (!parsed) return ''
  const r = Math.round(parsed.r * 255)
  const g = Math.round(parsed.g * 255)
  const b = Math.round(parsed.b * 255)
  if (!showAlpha) return `rgb(${r}, ${g}, ${b})`
  return `rgba(${r}, ${g}, ${b}, ${roundAlpha(parsed.a)})`
}

/**
 * 格式化展示在取色板旁的简明色值文案，如 #245CDB 或 #245CDB · 50%。
 * @param {ColorValue | null | undefined} value
 * @param {boolean} [showAlpha=true]
 * @returns {string}
 */
export function formatColorLabel(value, showAlpha = true) {
  const parsed = parseColor(value)
  if (!parsed) return '未设置'
  const hex = [parsed.r, parsed.g, parsed.b]
    .map(channel => Math.round(channel * 255).toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase()
  if (!showAlpha || parsed.a >= 0.995) return `#${hex}`
  return `#${hex} · ${Math.round(parsed.a * 100)}%`
}

/**
 * 将解析后的 RGBA 颜色按指定格式输出。
 * @param {ColorValue | null | undefined} value
 * @param {ColorFormat} format
 * @param {boolean} [showAlpha=true]
 * @returns {ColorTuple | ColorObject | string | null}
 */
export function formatColorValue(value, format, showAlpha = true) {
  const parsed = parseColor(value)
  if (!parsed) return null
  const normalized = showAlpha ? parsed : { ...parsed, a: 1 }
  if (format === 'tuple') return [normalized.r, normalized.g, normalized.b, normalized.a]
  if (format === 'object') return { ...normalized }
  return toCssRgba(normalized, showAlpha)
}
