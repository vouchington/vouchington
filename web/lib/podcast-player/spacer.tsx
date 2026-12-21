'use client'

import { useLayoutEffect } from 'react'
import { usePodcastPlayer } from './use-podcast-player'

/** Bottom padding spacer matching the mini-player height; place after footer in root layout. */
export function PodcastPlayerSpacer() {
  const { currentEpisode, miniPlayerHeight } = usePodcastPlayer()
  const height = currentEpisode ? (miniPlayerHeight ?? 64) : null

  // The consent banner is a sibling of the app shell, outside the player provider.
  useLayoutEffect(() => {
    if (height === null) return
    document.body.style.setProperty('--podcast-player-height', `${height}px`)
    return () => {
      document.body.style.removeProperty('--podcast-player-height')
    }
  }, [height])

  return height !== null ? (
    <div
      className='shrink-0'
      style={{ height }}
      aria-hidden='true'
    />
  ) : null
}
