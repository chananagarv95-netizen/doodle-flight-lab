/** Held-key state by KeyboardEvent.code. Text fields are left alone. */
const keys = new Set<string>()
const NO_SCROLL = new Set(['Space', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'])

export const isTyping = (e: Event) => {
  const t = e.target as HTMLElement | null
  return !!t && (t.tagName === 'TEXTAREA' || (t.tagName === 'INPUT' && (t as HTMLInputElement).type === 'text'))
}

export const isDown = (code: string) => keys.has(code)
export const axis = (pos: string[], neg: string[]) => (pos.some(isDown) ? 1 : 0) - (neg.some(isDown) ? 1 : 0)

window.addEventListener('keydown', (e) => {
  if (isTyping(e)) return
  keys.add(e.code)
  if (NO_SCROLL.has(e.code)) e.preventDefault()
})
window.addEventListener('keyup', (e) => keys.delete(e.code))
window.addEventListener('blur', () => keys.clear())
// Buttons and sliders keep focus after a click, so Space / arrows would re-trigger them mid-flight.
window.addEventListener('pointerup', () =>
  setTimeout(() => {
    const a = document.activeElement as HTMLElement | null
    if (a && a !== document.body && !(a.tagName === 'INPUT' && (a as HTMLInputElement).type === 'text')) a.blur()
  }),
)
