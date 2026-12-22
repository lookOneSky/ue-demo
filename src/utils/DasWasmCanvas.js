/**
 * @param {HTMLElement} container
 * @param {HTMLCanvasElement} canvas
 * @returns {() => void}
 */
export function mountWasmCanvas(container, canvas) {
  if (container.ownerDocument !== canvas.ownerDocument || canvas.contains(container)) {
    throw new Error('UE canvas 必须与视口位于同一页面，且不能包含视口容器。')
  }

  const parent = canvas.parentNode
  const nextSibling = canvas.nextSibling
  const style = canvas.getAttribute('style')
  if (parent !== container) container.appendChild(canvas)
  for (const [property, value] of Object.entries({
    position: 'relative',
    inset: 'auto',
    width: '100%',
    height: '100%',
    'max-width': 'none',
    'max-height': 'none',
    'min-width': '0',
    'min-height': '0',
    margin: '0',
    display: 'block',
    'box-sizing': 'border-box',
    'z-index': 'auto',
  })) {
    canvas.style.setProperty(property, value, 'important')
  }

  const preventContextMenu = event => event.preventDefault()
  const targets = container === canvas ? [canvas] : [container, canvas]
  for (const target of targets) {
    target.addEventListener?.('contextmenu', preventContextMenu)
  }

  let restored = false
  return () => {
    if (restored) return
    restored = true
    for (const target of targets) {
      target.removeEventListener?.('contextmenu', preventContextMenu)
    }
    if (style === null) canvas.removeAttribute('style')
    else canvas.setAttribute('style', style)
    if (parent) parent.insertBefore(canvas, nextSibling?.parentNode === parent ? nextSibling : null)
    else canvas.remove()
  }
}
