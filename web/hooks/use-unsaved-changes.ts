'use client'

import { useRouter } from 'next/navigation'
import { useLayoutEffect, useState } from 'react'
import { guardHistory, leaveForEntry } from './guard-history'

// Keyboard shortcuts and command selections can navigate without clicking a link.
const navigation = new EventTarget()

export function requestNavigation(href: string, push: (href: string) => void) {
  const event = new CustomEvent('navigate', { cancelable: true, detail: href })
  if (navigation.dispatchEvent(event)) push(href)
}

export function useUnsavedChanges(dirty: boolean) {
  const router = useRouter()
  const [destination, setDestination] = useState<
    string | { key: string } | { leave: () => void } | null
  >(null)

  // A failed send can restore a draft before passive effects run. Guard it before paint.
  useLayoutEffect(() => {
    if (!dirty) return

    function warn(event: BeforeUnloadEvent) {
      event.preventDefault()
    }

    function intercept(event: MouseEvent) {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        event.altKey ||
        !(event.target instanceof Element)
      )
        return
      const link = event.target.closest('a[href]')
      if (
        !(link instanceof HTMLAnchorElement) ||
        link.hasAttribute('download') ||
        // A form's own Cancel link: leaving without the text is what the reader asked for.
        link.hasAttribute('data-discards-changes') ||
        (link.target && link.target !== '_self')
      )
        return
      if (
        link.origin !== window.location.origin ||
        (link.pathname === window.location.pathname && link.search === window.location.search)
      )
        return

      // Capture before Next Link handles the click, including links outside the form.
      event.preventDefault()
      setDestination(link.pathname + link.search + link.hash)
    }

    function interceptNavigation(event: Event) {
      // Another guarded form on the page may have asked already.
      if (event.defaultPrevented) return
      if (!(event instanceof CustomEvent) || typeof event.detail !== 'string') return
      event.preventDefault()
      setDestination(event.detail)
    }

    const unguard = guardHistory(setDestination)
    navigation.addEventListener('navigate', interceptNavigation)
    window.addEventListener('beforeunload', warn)
    document.addEventListener('click', intercept, true)
    return () => {
      unguard?.()
      navigation.removeEventListener('navigate', interceptNavigation)
      window.removeEventListener('beforeunload', warn)
      document.removeEventListener('click', intercept, true)
    }
  }, [dirty])

  if (!dirty && destination !== null) setDestination(null)

  return {
    ask: (leave: () => void) => setDestination(current => current ?? { leave }),
    open: dirty && destination !== null,
    cancel: () => setDestination(null),
    handleLeave() {
      if (typeof destination === 'string') router.push(destination)
      else if (destination && 'leave' in destination) destination.leave()
      else if (destination) leaveForEntry(destination.key)
      setDestination(null)
    },
  }
}
