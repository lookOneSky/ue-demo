/**
 * @typedef {{ left: number, top: number, width: number, height: number }} FloatingRect
 * @typedef {'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw'} ResizeDirection
 */

const MIN_VISIBLE_HEADER_HEIGHT = 48
const MIN_VISIBLE_HORIZONTAL = 120

function clamp(value, min, max) {
  if (max < min) return min
  return Math.min(Math.max(value, min), max)
}

export function getFloatingMinSize(viewportWidth, viewportHeight) {
  return {
    minWidth: Math.min(360, Math.max(200, Math.floor(viewportWidth) - 16)),
    minHeight: Math.min(260, Math.max(180, Math.floor(viewportHeight) - 16)),
  }
}

/**
 * @param {number} viewportWidth
 * @param {number} viewportHeight
 * @returns {FloatingRect}
 */
export function createDefaultFloatingRect(viewportWidth, viewportHeight) {
  const safeW = Math.max(240, Math.floor(viewportWidth))
  const safeH = Math.max(200, Math.floor(viewportHeight))
  const margin = safeW <= 700 ? 8 : 20
  const { minWidth, minHeight } = getFloatingMinSize(safeW, safeH)
  const width = Math.round(clamp(Math.min(safeW * 0.82, 1180), minWidth, Math.max(minWidth, safeW - margin * 2)))
  const height = Math.round(clamp(Math.min(safeH * 0.78, 760), minHeight, Math.max(minHeight, safeH - margin * 2)))
  return {
    left: Math.round((safeW - width) / 2),
    top: Math.round((safeH - height) / 2),
    width,
    height,
  }
}

/**
 * @param {FloatingRect} rect
 * @param {number} viewportWidth
 * @param {number} viewportHeight
 * @returns {FloatingRect}
 */
export function clampFloatingRect(rect, viewportWidth, viewportHeight) {
  const safeW = Math.max(240, Math.floor(viewportWidth))
  const safeH = Math.max(200, Math.floor(viewportHeight))
  const { minWidth, minHeight } = getFloatingMinSize(safeW, safeH)
  const width = Math.round(clamp(rect.width, minWidth, Math.max(minWidth, safeW)))
  const height = Math.round(clamp(rect.height, minHeight, Math.max(minHeight, safeH)))
  const visibleX = Math.min(MIN_VISIBLE_HORIZONTAL, width)
  const left = Math.round(clamp(rect.left, visibleX - width, safeW - visibleX))
  const top = Math.round(clamp(rect.top, 0, Math.max(0, safeH - MIN_VISIBLE_HEADER_HEIGHT)))
  return { left, top, width, height }
}

/**
 * @param {FloatingRect} startRect
 * @param {number} dx
 * @param {number} dy
 * @param {number} viewportWidth
 * @param {number} viewportHeight
 * @returns {FloatingRect}
 */
export function moveFloatingRect(startRect, dx, dy, viewportWidth, viewportHeight) {
  return clampFloatingRect(
    {
      left: startRect.left + dx,
      top: startRect.top + dy,
      width: startRect.width,
      height: startRect.height,
    },
    viewportWidth,
    viewportHeight,
  )
}

/**
 * @param {FloatingRect} startRect
 * @param {ResizeDirection} direction
 * @param {number} dx
 * @param {number} dy
 * @param {number} viewportWidth
 * @param {number} viewportHeight
 * @returns {FloatingRect}
 */
export function resizeFloatingRect(startRect, direction, dx, dy, viewportWidth, viewportHeight) {
  const safeW = Math.max(240, Math.floor(viewportWidth))
  const safeH = Math.max(200, Math.floor(viewportHeight))
  const { minWidth, minHeight } = getFloatingMinSize(safeW, safeH)

  let left = startRect.left
  let top = startRect.top
  let width = startRect.width
  let height = startRect.height

  if (direction.includes('e')) {
    const maxWidth = Math.max(minWidth, Math.min(safeW, safeW - startRect.left))
    width = Math.round(clamp(startRect.width + dx, minWidth, maxWidth))
  } else if (direction.includes('w')) {
    const right = startRect.left + startRect.width
    const minLeft = Math.min(startRect.left, Math.max(0, right - safeW))
    const maxLeft = right - minWidth
    left = Math.round(clamp(startRect.left + dx, minLeft, maxLeft))
    width = Math.round(right - left)
  }

  if (direction.includes('s')) {
    const maxHeight = Math.max(minHeight, Math.min(safeH, safeH - startRect.top))
    height = Math.round(clamp(startRect.height + dy, minHeight, maxHeight))
  } else if (direction.includes('n')) {
    const bottom = startRect.top + startRect.height
    const minTop = Math.max(0, bottom - safeH)
    const maxTop = bottom - minHeight
    top = Math.round(clamp(startRect.top + dy, minTop, maxTop))
    height = Math.round(bottom - top)
  }

  return clampFloatingRect({ left, top, width, height }, safeW, safeH)
}
