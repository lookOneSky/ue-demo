export interface FloatingRect {
  left: number
  top: number
  width: number
  height: number
}

export type ResizeDirection = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw'

export function getFloatingMinSize(viewportWidth: number, viewportHeight: number): {
  minWidth: number
  minHeight: number
}

export function createDefaultFloatingRect(viewportWidth: number, viewportHeight: number): FloatingRect

export function clampFloatingRect(
  rect: FloatingRect,
  viewportWidth: number,
  viewportHeight: number,
): FloatingRect

export function moveFloatingRect(
  startRect: FloatingRect,
  dx: number,
  dy: number,
  viewportWidth: number,
  viewportHeight: number,
): FloatingRect

export function resizeFloatingRect(
  startRect: FloatingRect,
  direction: ResizeDirection,
  dx: number,
  dy: number,
  viewportWidth: number,
  viewportHeight: number,
): FloatingRect
