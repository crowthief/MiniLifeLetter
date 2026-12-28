import type { Editor } from '@tiptap/core'

type Box = { left: number; top: number; bottom: number }

/**
 * Where the browser itself puts the caret. ProseMirror's coordsAtPos takes the wrong edge of the last
 * glyph in right-to-left text (the bar sat one letter off at the end of every Persian line), while the
 * selection range follows the real text direction. Null on an empty line, where the range has no box.
 */
function browserCaret(): Box | null {
  const s = window.getSelection()
  if (!s || s.rangeCount === 0) return null
  const r = s.getRangeAt(0).cloneRange()
  r.collapse(true)
  const b = r.getClientRects()[0]
  return b && b.height > 0 ? b : null
}

/**
 * Smooth caret: hides the native blinking caret and draws one absolutely-positioned bar that glides to
 * the cursor with a CSS transition. It is only a visual layer: if the position cannot be measured, or
 * lands outside the page, it hides itself and the native caret comes back, so typing never depends on it.
 *
 * Returns a cleanup function.
 */
export function attachSmoothCaret(editor: Editor, host: HTMLElement): () => void {
  const bar = document.createElement('div')
  bar.className = 'smooth-caret'
  host.appendChild(bar)

  let raf = 0
  const place = (): void => {
    cancelAnimationFrame(raf)
    raf = requestAnimationFrame(() => {
      const { from, empty } = editor.state.selection
      if (!editor.isFocused || !empty) { host.classList.remove('caret-on'); return }
      try {
        const c: Box = browserCaret() ?? editor.view.coordsAtPos(from)
        const h = host.getBoundingClientRect()
        const height = c.bottom - c.top
        const x = c.left - h.left
        // A bar outside the page would hide the caret completely (the native one is turned off while
        // the bar is on), so anything that does not land inside the host falls back to the native caret.
        if (!Number.isFinite(height) || height <= 0 || !Number.isFinite(x) || x < -2 || x > h.width + 2) {
          throw new Error('outside')
        }
        bar.style.transform = `translate(${x}px, ${c.top - h.top}px)`
        bar.style.height = `${height}px`
        host.classList.add('caret-on')
      } catch {
        host.classList.remove('caret-on') // fall back to the native caret
      }
    })
  }

  editor.on('selectionUpdate', place)
  editor.on('transaction', place)
  editor.on('focus', place)
  editor.on('blur', place)
  window.addEventListener('resize', place)
  place()

  return () => {
    cancelAnimationFrame(raf)
    editor.off('selectionUpdate', place)
    editor.off('transaction', place)
    editor.off('focus', place)
    editor.off('blur', place)
    window.removeEventListener('resize', place)
    host.classList.remove('caret-on')
    bar.remove()
  }
}
