import { isSingleKeyPress } from '@/lib/single-key-shortcuts'

const shortcuts = new Map<string, 'same' | 'different' | 'skip'>([
  ['s', 'same'],
  ['d', 'different'],
  ['k', 'skip'],
])
export function calibrationShortcut(event: KeyboardEvent) {
  if (event.repeat || !isSingleKeyPress(event)) return
  return shortcuts.get(event.key)
}
