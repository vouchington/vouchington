export type BookmarkToggleChange = {
  entityType: string
  entityId: string
  predicate: 'hide' | 'save'
  active: boolean
}

const BOOKMARK_TOGGLE_EVENT = 'bookmark-toggle-change'

class BookmarkToggleEvent extends Event {
  readonly detail: BookmarkToggleChange

  constructor(detail: BookmarkToggleChange) {
    super(BOOKMARK_TOGGLE_EVENT)
    this.detail = detail
  }
}

/** Tells every other button for the same item that a save or hide was stored. */
export function publishBookmarkToggle(change: BookmarkToggleChange) {
  window.dispatchEvent(new BookmarkToggleEvent(change))
}

export function subscribeBookmarkToggles(receive: (change: BookmarkToggleChange) => void) {
  function listener(event: Event) {
    if (event instanceof BookmarkToggleEvent) receive(event.detail)
  }
  window.addEventListener(BOOKMARK_TOGGLE_EVENT, listener)
  return () => window.removeEventListener(BOOKMARK_TOGGLE_EVENT, listener)
}
