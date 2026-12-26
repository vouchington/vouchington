'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'

export function useUnsavedChanges(dirty: boolean) {
  const router = useRouter()
  const [destination, setDestination] = useState<string | null>(null)

  useEffect(() => {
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

    window.addEventListener('beforeunload', warn)
    document.addEventListener('click', intercept, true)
    return () => {
      window.removeEventListener('beforeunload', warn)
      document.removeEventListener('click', intercept, true)
    }
  }, [dirty])

  if (!dirty && destination !== null) setDestination(null)

  return {
    open: dirty && destination !== null,
    cancel: () => setDestination(null),
    handleLeave() {
      if (destination) router.push(destination)
      setDestination(null)
    },
  }
}
