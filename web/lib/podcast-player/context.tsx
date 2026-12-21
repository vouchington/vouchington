'use client'

import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import * as Sentry from '@sentry/nextjs'
import { useAuth } from '@/lib/auth/context'
import { fetchPlaybackPosition, reportPlaybackPosition } from '@/lib/api/client/podcast-playback'
import { PodcastMiniPlayer } from './mini-player'
import { PodcastPlayerContext } from './use-podcast-player'
import type { PodcastEpisode } from './types'

export function PodcastPlayerProvider({ children }: { children: React.ReactNode }) {
  const [currentEpisode, setCurrentEpisode] = useState<PodcastEpisode | null>(null)
  const [miniPlayerHeight, setMiniPlayerHeight] = useState<number | null>(null)
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const { isAuthenticated } = useAuth()
  const isAuthenticatedRef = useRef(isAuthenticated)
  useEffect(() => {
    isAuthenticatedRef.current = isAuthenticated
  }, [isAuthenticated])

  const reportChainRef = useRef(Promise.resolve())
  const resumePositionRef = useRef<number | null>(null)
  const queueRef = useRef<PodcastEpisode[]>([])
  const doReport = useCallback(
    (episode: PodcastEpisode, positionSeconds: number, completed = false) => {
      const report = () =>
        isAuthenticatedRef.current
          ? reportPlaybackPosition(episode.episodeId, {
              position_seconds: positionSeconds,
              completed,
            }).catch((err: unknown) => {
              Sentry.captureException(err)
            })
          : Promise.resolve()
      // oxlint-disable-next-line promise/prefer-catch -- Run each report once after either prior outcome; catch would retry a failed report.
      const nextReport = reportChainRef.current.then(report, report)
      reportChainRef.current = nextReport.catch((err: unknown) => {
        Sentry.captureException(err)
      })
      return nextReport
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
      void doReport(currentEpisode, audio.currentTime)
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

    function handleLoadedMetadata() {
      if (resumePositionRef.current !== null && resumePositionRef.current > 0) {
        const duration = Number.isFinite(audio!.duration) ? audio!.duration : Infinity
        audio!.currentTime = Math.min(resumePositionRef.current, Math.max(0, duration - 1))
        resumePositionRef.current = null
      }
    }
    function savePosition() {
      if (audio && currentEpisode)
        void reportFromEffect(currentEpisode, audio.currentTime, audio.ended)
    }
    function handleVisibilityChange() {
      if (document.hidden) savePosition()
    }
    function handleEnded() {
      if (!audio || !currentEpisode) return
      void reportFromEffect(currentEpisode, audio.currentTime, true)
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
    window.addEventListener('pagehide', savePosition)

    return () => {
      audio.pause()
      audio.removeEventListener('loadedmetadata', handleLoadedMetadata)
      audio.removeEventListener('seeked', savePosition)
      audio.removeEventListener('pause', savePosition)
      audio.removeEventListener('ended', handleEnded)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      window.removeEventListener('pagehide', savePosition)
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
