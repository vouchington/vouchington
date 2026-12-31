'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'

export function NearViewportMedia({ children, video }: { children: ReactNode; video: boolean }) {
  const target = useRef<HTMLDivElement>(null)
  const [ready, setReady] = useState(false)
  useEffect(() => {
    if (!target.current || ready) return
    const observer = new IntersectionObserver(
      entries => {
        if (entries.some(entry => entry.isIntersecting)) setReady(true)
      },
      { rootMargin: '320px 0px' },
    )
    observer.observe(target.current)
    return () => observer.disconnect()
  }, [ready])
  return (
    <div
      ref={target}
      className={ready ? undefined : video ? 'aspect-video' : 'min-h-24'}
    >
      {ready ? children : null}
    </div>
  )
}
