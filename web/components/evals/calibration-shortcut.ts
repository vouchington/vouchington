const shortcuts = new Map<string, 'same' | 'different' | 'skip'>([
  ['s', 'same'],
  ['d', 'different'],
  ['k', 'skip'],
])
export function calibrationShortcut(event: KeyboardEvent, panel: HTMLFieldSetElement | null) {
  if (
    panel?.closest('details:not([open])') ||
    event.altKey ||
    event.metaKey ||
    event.ctrlKey ||
    event.repeat ||
    event.target instanceof HTMLSelectElement ||
    event.target instanceof HTMLInputElement ||
    event.target instanceof HTMLTextAreaElement
  )
    return
  return shortcuts.get(event.key)
}
