'use client'

import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import * as Sentry from '@sentry/nextjs'
import { useAuth } from '@/lib/auth/context'
import { fetchPlaybackPosition, reportPlaybackPosition } from '@/lib/api/client/podcast-playback'
import { PodcastMiniPlayer } from './mini-player'
import { PodcastPlayerContext } from './use-podcast-player'
import type { PodcastEpisode } from './types'

type EpisodeReports = {
  inFlight: number
  pending?: () => Promise<void>
}

export function PodcastPlayerProvider({ children }: { children: React.ReactNode }) {
  const [currentEpisode, setCurrentEpisode] = useState<PodcastEpisode | null>(null)
  const [miniPlayerHeight, setMiniPlayerHeight] = useState<number | null>(null)
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const { isAuthenticated } = useAuth()
  const isAuthenticatedRef = useRef(isAuthenticated)
  useEffect(() => {
    isAuthenticatedRef.current = isAuthenticated
  }, [isAuthenticated])

  const sessionRef = useRef<string | null>(null)
  const sequenceRef = useRef(0)
  const reportsRef = useRef(new Map<string, EpisodeReports>())
  const resumePositionRef = useRef<number | null>(null)
  const queueRef = useRef<PodcastEpisode[]>([])
  const doReport = useCallback(
    (
      { episodeId }: PodcastEpisode,
      positionSeconds: number,
      completed = false,
      delivery: 'ordered' | 'immediate' = 'ordered',
    ) => {
      if (!isAuthenticatedRef.current) return
      sessionRef.current ??= crypto.randomUUID()
      const sessionId = sessionRef.current
      // Allocate before queueing so a dismissal can supersede pending progress.
      const sequence = ++sequenceRef.current
      const reports = reportsRef.current
      const state: EpisodeReports = reports.get(episodeId) ?? { inFlight: 0 }
      reports.set(episodeId, state)

      async function send() {
        state.inFlight++
        try {
          if (isAuthenticatedRef.current) {
            await reportPlaybackPosition(episodeId, {
              playback_session_id: sessionId,
              sequence,
              position_seconds: positionSeconds,
              completed,
            })
          }
        } catch (err) {
          Sentry.captureException(err)
        } finally {
          state.inFlight--
          if (state.inFlight === 0) {
            const pending = state.pending
            state.pending = undefined
            if (pending) void pending()
            else reports.delete(episodeId)
          }
        }
      }

      // Only the latest unsent position matters. Dismissal cannot wait for a response.
      if (state.inFlight && delivery === 'ordered') {
        state.pending = send
      } else {
        state.pending = undefined
        void send()
      }
    },
    [],
  )
  const reportFromEffect = useEffectEvent(doReport)
  const setQueue = useCallback((episodes: PodcastEpisode[]) => {
    queueRef.current = episodes
  }, [])

  const playEpisode = useCallback(
    (episode: PodcastEpisode) => {
      if (currentEpisode?.episodeId === episode.episodeId) {
        audioRef.current?.play().catch(Sentry.captureException)
        return
      }
      if (!queueRef.current.some(e => e.episodeId === episode.episodeId)) {
        queueRef.current = [episode]
      }
      setCurrentEpisode(episode)
      resumePositionRef.current = null
    },
    [currentEpisode],
  )
  const clearEpisode = useCallback(() => {
    const audio = audioRef.current
    if (audio && currentEpisode && !audio.paused) {
      doReport(currentEpisode, audio.currentTime)
    }
    if (audio) {
      audio.pause()
      audio.src = ''
    }
    setCurrentEpisode(null)
    setMiniPlayerHeight(null)
    resumePositionRef.current = null
  }, [currentEpisode, doReport])
  useEffect(() => {
    if (!currentEpisode || !isAuthenticatedRef.current) return undefined
    const lifetime = new AbortController()
    fetchPlaybackPosition(currentEpisode.episodeId)
      .then(pos => {
        if (lifetime.signal.aborted) return
        const seekTime = pos && !pos.completed_at ? pos.position_seconds : 0
        resumePositionRef.current = seekTime
        const audio = audioRef.current
        if (audio && audio.readyState >= 1 && seekTime > 0) {
          const dur = Number.isFinite(audio.duration) ? audio.duration : Infinity
          audio.currentTime = Math.min(seekTime, Math.max(0, dur - 1))
          resumePositionRef.current = null
        }
      })
      .catch(() => {
        if (!lifetime.signal.aborted) resumePositionRef.current = 0
      })
    return () => {
      lifetime.abort()
    }
  }, [currentEpisode])
  useEffect(() => {
    const audio = audioRef.current
    if (!audio || !currentEpisode) return undefined

    const handleLoadedMetadata = () => {
      if (resumePositionRef.current !== null && resumePositionRef.current > 0) {
        const duration = Number.isFinite(audio.duration) ? audio.duration : Infinity
        audio.currentTime = Math.min(resumePositionRef.current, Math.max(0, duration - 1))
        resumePositionRef.current = null
      }
    }
    const savePosition = () => reportFromEffect(currentEpisode, audio.currentTime, audio.ended)
    const saveOnDismissal = () =>
      reportFromEffect(currentEpisode, audio.currentTime, audio.ended, 'immediate')
    function handleVisibilityChange() {
      if (document.hidden) saveOnDismissal()
    }
    const handleEnded = () => {
      reportFromEffect(currentEpisode, audio.currentTime, true)
      const queue = queueRef.current
      const idx = queue.findIndex(e => e.episodeId === currentEpisode.episodeId)
      const next = idx !== -1 ? queue[idx + 1] : undefined
      if (next) {
        setCurrentEpisode(next)
        resumePositionRef.current = null
      }
    }
    audio.addEventListener('loadedmetadata', handleLoadedMetadata)
    audio.addEventListener('seeked', savePosition)
    audio.addEventListener('pause', savePosition)
    audio.addEventListener('ended', handleEnded)
    document.addEventListener('visibilitychange', handleVisibilityChange)
    window.addEventListener('pagehide', saveOnDismissal)

    return () => {
      // The browser dispatches pause after these listeners have been removed.
      if (!audio.paused) savePosition()
      audio.pause()
      audio.removeEventListener('loadedmetadata', handleLoadedMetadata)
      audio.removeEventListener('seeked', savePosition)
      audio.removeEventListener('pause', savePosition)
      audio.removeEventListener('ended', handleEnded)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      window.removeEventListener('pagehide', saveOnDismissal)
    }
  }, [currentEpisode])
  const value = useMemo(
    () => ({ currentEpisode, miniPlayerHeight, playEpisode, clearEpisode, setQueue }),
    [currentEpisode, miniPlayerHeight, playEpisode, clearEpisode, setQueue],
  )

  return (
    <PodcastPlayerContext value={value}>
      {children}
      {currentEpisode ? (
        <PodcastMiniPlayer
          key={currentEpisode.episodeId}
          episode={currentEpisode}
          onClose={clearEpisode}
          audioRef={audioRef}
          onHeightChange={setMiniPlayerHeight}
        />
      ) : null}
    </PodcastPlayerContext>
  )
}
