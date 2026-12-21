import { useEffect, useState } from 'react'

/**
 * Things that keep their own mouse behaviour: cards (dnd-kit marks every draggable with role="button"),
 * buttons, fields, links, menus. Everything else (empty column space, gaps between columns) pans.
 */
const INTERACTIVE = 'button, a, input, textarea, select, label, form, [role="button"], [role="menu"], [data-no-pan]'

/**
 * Grab-and-drag to scroll a board sideways with the mouse (the "hand").
 * Only empty board space starts a pan, so card drag-and-drop is unaffected.
 * Touch screens already swipe natively, so this only handles the mouse.
 */
export function useDragScroll<T extends HTMLElement>() {
  // A callback ref, so boards that mount later (after loading, or once a column exists) still get it.
  const [el, setEl] = useState<T | null>(null)

  useEffect(() => {
    if (!el) return
    let startX = 0
    let startScroll = 0
    let panning = false

    const onDown = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' || e.button !== 0) return
      if ((e.target as HTMLElement).closest(INTERACTIVE)) return
      if (el.scrollWidth <= el.clientWidth) return
      panning = true
      startX = e.clientX
      startScroll = el.scrollLeft
      el.setPointerCapture(e.pointerId)
      el.classList.add('is-panning')
      e.preventDefault() // no text selection while dragging
    }
    const onMove = (e: PointerEvent) => {
      if (panning) el.scrollLeft = startScroll - (e.clientX - startX)
    }
    const onUp = (e: PointerEvent) => {
      if (!panning) return
      panning = false
      el.classList.remove('is-panning')
      if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId)
    }

    el.addEventListener('pointerdown', onDown)
    el.addEventListener('pointermove', onMove)
    el.addEventListener('pointerup', onUp)
    el.addEventListener('pointercancel', onUp)
    return () => {
      el.removeEventListener('pointerdown', onDown)
      el.removeEventListener('pointermove', onMove)
      el.removeEventListener('pointerup', onUp)
      el.removeEventListener('pointercancel', onUp)
    }
  }, [el])

  return setEl
}
