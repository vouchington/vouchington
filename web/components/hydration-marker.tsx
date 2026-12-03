'use client'

import { useEffect } from 'react'

// Effects run only after React has committed hydration, so this attribute is a real signal that the
// root has hydrated and its handlers are attached. Playwright waits for it before interacting.
export function HydrationMarker() {
  useEffect(() => {
    document.documentElement.setAttribute('data-hydrated', 'true')
  }, [])
  return null
}
