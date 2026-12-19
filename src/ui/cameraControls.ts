import { PAN_KEYS } from '../render/camera'
import type { World } from '../render/world'

export function bindCameraControls(el: HTMLElement, v: World, cancelPress: () => void) {
  function wheel(e: WheelEvent) {
    e.preventDefault()
    const b = el.getBoundingClientRect()
    const delta = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? b.height : 1)
    v.camera(v.zoom * Math.exp(-delta * 0.0022), { x: e.clientX - b.left, y: e.clientY - b.top })
  }
  function usesKeyboard(target: EventTarget | null) {
    return (
      target instanceof Element &&
      target.closest('input, textarea, select, [contenteditable], [role="combobox"], dialog[open]')
    )
  }
  function keyDown(e: KeyboardEvent) {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || usesKeyboard(e.target)) return
    if (v.drag && e.key === 'Escape') {
      v.drag = undefined
      cancelPress()
      v.refresh()
    }
    if (v.drag && e.key === 'Shift') {
      v.drag.additive = true
      v.refresh()
    }
    const key = e.key.toLowerCase()
    if (key !== 'home' && !PAN_KEYS.has(key)) return
    e.preventDefault()
    if (e.repeat) return
    if (key === 'home') v.reset()
    else v.view.setPanKey(key, true)
  }
  function keyUp(e: KeyboardEvent) {
    if (v.drag && e.key === 'Shift') {
      v.drag.additive = false
      v.refresh()
    }
    v.view.setPanKey(e.key.toLowerCase(), false)
  }
  const stopPan = () => v.view.stopPan()
  const listeners = new AbortController()
  const { signal } = listeners
  el.addEventListener('wheel', wheel, { passive: false, signal })
  window.addEventListener('keydown', keyDown, { signal })
  window.addEventListener('keyup', keyUp, { signal })
  window.addEventListener('blur', stopPan, { signal })
  document.addEventListener('visibilitychange', stopPan, { signal })
  document.addEventListener(
    'focusin',
    (e) => {
      if (usesKeyboard(e.target)) stopPan()
    },
    { signal },
  )

  return () => listeners.abort()
}
