import type { List } from '@/types/api-responses'

type ListChange =
  | { type: 'created'; list: List }
  | { type: 'updated'; list: List }
  | { type: 'deleted'; listId: string }

const EVENT = 'lists:changed'

/** Tells the sidebar about a list the member just created, edited or deleted. */
export function announceListChange(change: ListChange): void {
  window.dispatchEvent(new CustomEvent<ListChange>(EVENT, { detail: change }))
}

export function onListChange(handle: (change: ListChange) => void): () => void {
  const listener = (event: Event) => handle((event as CustomEvent<ListChange>).detail)
  window.addEventListener(EVENT, listener)
  return () => window.removeEventListener(EVENT, listener)
}

export function applyListChange(lists: List[], change: ListChange): List[] {
  if (change.type === 'deleted') return lists.filter(list => list.id !== change.listId)
  if (change.type === 'updated')
    return lists.map(list => (list.id === change.list.id ? change.list : list))
  return [change.list, ...lists.filter(list => list.id !== change.list.id)]
}
