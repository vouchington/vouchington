'use client'

import { authRecoveryFetch } from './auth-recovery-fetch'
import { clientApi } from './instance'

export type PlaybackPositionResponse = {
  position_seconds: number
  completed_at: string | null
}

/**
 * Reports the current playback position to the server.
 * Only called when the user is authenticated.
 */
export async function reportPlaybackPosition(
  episodeId: string,
  body: {
    playback_session_id: string
    sequence: number
    position_seconds: number
    completed?: boolean
  },
): Promise<void> {
  const response = await authRecoveryFetch(
    `/api/v1/podcast-episodes/${encodeURIComponent(episodeId)}/playback-position`,
    {
      method: 'PUT',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      keepalive: true,
      signal: AbortSignal.timeout(10_000),
    },
  )
  if (!response.ok) throw new Error(`Playback position save failed (${response.status})`)
}

/**
 * Fetches the saved playback position for an episode.
 * Called once when an episode is loaded into the global player to resume playback.
 * Only called when the user is authenticated.
 */
export async function fetchPlaybackPosition(
  episodeId: string,
): Promise<PlaybackPositionResponse | null> {
  const res = await clientApi.get<{ playback_position: PlaybackPositionResponse | null }>(
    `/api/v1/podcast-episodes/${encodeURIComponent(episodeId)}/playback-position`,
  )
  return res.playback_position
}
