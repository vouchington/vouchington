'use client'

import * as React from 'react'

interface CommandListRegistration {
  list: HTMLElement | null
  setList: (list: HTMLElement | null) => void
}

export const CommandListContext = React.createContext<CommandListRegistration>({
  list: null,
  setList: () => {},
})

function getHighlightedItemId(list: HTMLElement | null) {
  return list?.querySelector('[cmdk-item][aria-selected="true"]')?.id
}

export function useHighlightedItemId(list: HTMLElement | null) {
  const subscribe = React.useCallback(
    (onChange: () => void) => {
      if (!list) return () => {}
      const observer = new MutationObserver(onChange)
      observer.observe(list, {
        attributes: true,
        attributeFilter: ['aria-selected'],
        childList: true,
        subtree: true,
      })
      return () => observer.disconnect()
    },
    [list],
  )
  return React.useSyncExternalStore(
    subscribe,
    () => getHighlightedItemId(list),
    () => undefined,
  )
}
