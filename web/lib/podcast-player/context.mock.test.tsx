import { act, fireEvent, render, waitFor } from '@testing-library/react'
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { usePodcastPlayer } from './use-podcast-player'

const { mockFetchPlaybackPosition, mockReportPlaybackPosition } = vi.hoisted(() => ({
  mockFetchPlaybackPosition: vi.fn<VitestLooseMock>(),
  mockReportPlaybackPosition: vi.fn<VitestLooseMock>(),
}))

const { mockFetchPodcastEpisodeChapters } = vi.hoisted(() => ({
  mockFetchPodcastEpisodeChapters: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/api/client/podcast-playback'), () => ({
  fetchPlaybackPosition: mockFetchPlaybackPosition,
  reportPlaybackPosition: mockReportPlaybackPosition,
}))

vi.mock(import('@/lib/api/client/podcast-episode-chapters'), () => ({
  fetchPodcastEpisodeChapters: mockFetchPodcastEpisodeChapters,
}))

import {
  AuthedWrapper,
  CaptureContext,
  makeEpisode,
} from '@/test-helpers/lib/podcast-player-authed'

describe('PodcastPlayerProvider (authenticated)', () => {
  beforeEach(() => {
    mockFetchPlaybackPosition.mockReset()
    mockReportPlaybackPosition.mockReset()
    mockFetchPodcastEpisodeChapters.mockReset()
    mockFetchPlaybackPosition.mockResolvedValue(null)
    mockReportPlaybackPosition.mockResolvedValue(undefined)
    mockFetchPodcastEpisodeChapters.mockResolvedValue({ chapters: [] })
  })

  it('calls fetchPlaybackPosition when episode changes (authenticated)', async () => {
    let context: ReturnType<typeof usePodcastPlayer> | null = null
    render(
      <AuthedWrapper>
        <CaptureContext onContext={value => (context = value)} />
      </AuthedWrapper>,
    )

    await act(async () => {
      context!.playEpisode(makeEpisode('ep-1'))
    })

    expect(mockFetchPlaybackPosition).toHaveBeenCalledWith('ep-1')
  })

  it('renders the mini-player when an episode is set', async () => {
    let context: ReturnType<typeof usePodcastPlayer> | null = null
    render(
      <AuthedWrapper>
        <CaptureContext onContext={value => (context = value)} />
      </AuthedWrapper>,
    )

    expect(document.querySelector('[data-pw="podcast-mini-player"]')).toBeNull()

    await act(async () => {
      context!.playEpisode(makeEpisode('ep-show'))
    })

    expect(document.querySelector('[data-pw="podcast-mini-player"]')).not.toBeNull()
  })

  it('hides the mini-player after clearEpisode', async () => {
    let context: ReturnType<typeof usePodcastPlayer> | null = null
    render(
      <AuthedWrapper>
        <CaptureContext onContext={value => (context = value)} />
      </AuthedWrapper>,
    )

    await act(async () => {
      context!.playEpisode(makeEpisode('ep-clear'))
    })
    expect(document.querySelector('[data-pw="podcast-mini-player"]')).not.toBeNull()

    await act(async () => {
      context!.clearEpisode()
    })
    expect(document.querySelector('[data-pw="podcast-mini-player"]')).toBeNull()
  })

  it('shows episode title and show name in the mini-player', async () => {
    let context: ReturnType<typeof usePodcastPlayer> | null = null
    render(
      <AuthedWrapper>
        <CaptureContext onContext={value => (context = value)} />
      </AuthedWrapper>,
    )

    const ep = makeEpisode('ep-title')
    await act(async () => {
      context!.playEpisode(ep)
    })

    const titleEl = document.querySelector('[data-pw="podcast-mini-player-title"]')
    expect(titleEl?.textContent).toBe(ep.title)
  })

  it('reports position on pause', async () => {
    let context: ReturnType<typeof usePodcastPlayer> | null = null
    const { container } = render(
      <AuthedWrapper>
        <CaptureContext onContext={value => (context = value)} />
      </AuthedWrapper>,
    )

    const ep = makeEpisode('ep-pause')
    await act(async () => {
      context!.playEpisode(ep)
    })

    const audio = container.querySelector('audio')!
    await act(async () => {
      fireEvent.play(audio)
    })
    await act(async () => {
      fireEvent.pause(audio)
    })
    await act(async () => {})

    expect(mockReportPlaybackPosition).toHaveBeenCalledWith(
      'ep-pause',
      expect.objectContaining({ completed: false, observed_at_ms: expect.any(Number) }),
    )
  })

  it('reports completed position on audio ended', async () => {
    let context: ReturnType<typeof usePodcastPlayer> | null = null
    const { container } = render(
      <AuthedWrapper>
        <CaptureContext onContext={value => (context = value)} />
      </AuthedWrapper>,
    )

    const ep = makeEpisode('ep-ended')
    await act(async () => {
      context!.playEpisode(ep)
    })

    const audio = container.querySelector('audio')!
    await act(async () => {
      fireEvent(audio, new Event('ended'))
    })
    await act(async () => {})

    expect(mockReportPlaybackPosition).toHaveBeenCalledWith(
      'ep-ended',
      expect.objectContaining({ completed: true, observed_at_ms: expect.any(Number) }),
    )
  })

  async function startEpisode(id: string) {
    let context: ReturnType<typeof usePodcastPlayer> | null = null
    const { container } = render(
      <AuthedWrapper>
        <CaptureContext onContext={value => (context = value)} />
      </AuthedWrapper>,
    )
    const play = (episodeId: string) =>
      act(async () => context!.playEpisode(makeEpisode(episodeId)))
    await play(id)
    return { play, audio: container.querySelector('audio')! }
  }

  it('saves the playing episode before pausing it on an episode switch', async () => {
    const { audio, play } = await startEpisode('first')
    Object.defineProperty(audio, 'paused', { value: false, configurable: true })
    audio.currentTime = 73
    const pause = vi.spyOn(audio, 'pause').mockImplementation(() => {
      audio.currentTime = 0
    })

    await play('second')

    expect(mockReportPlaybackPosition).toHaveBeenCalledWith('first', {
      observed_at_ms: expect.any(Number),
      position_seconds: 73,
      completed: false,
    })
    expect(mockReportPlaybackPosition).toHaveBeenCalledBefore(pause)
  })

  it.each(['visibilitychange', 'pagehide'])(
    'starts the %s save immediately and supersedes queued progress',
    async event => {
      const progress = Promise.withResolvers<void>()
      mockReportPlaybackPosition.mockReturnValueOnce(progress.promise)
      const { audio } = await startEpisode('playing')
      audio.currentTime = 10
      fireEvent.seeked(audio)
      audio.currentTime = 20
      fireEvent.seeked(audio)
      expect(mockReportPlaybackPosition).toHaveBeenCalledTimes(1)

      audio.currentTime = 30
      if (event === 'visibilitychange') {
        const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
        document.dispatchEvent(new Event(event))
        hidden.mockRestore()
      } else {
        window.dispatchEvent(new Event(event))
      }
      expect(mockReportPlaybackPosition).toHaveBeenCalledTimes(2)
      const [first, dismissal] = mockReportPlaybackPosition.mock.calls
      expect(dismissal![1].observed_at_ms).toBeGreaterThan(first![1].observed_at_ms)
      expect(mockReportPlaybackPosition).toHaveBeenLastCalledWith('playing', {
        observed_at_ms: expect.any(Number),
        position_seconds: 30,
        completed: false,
      })
      await act(async () => progress.resolve())
      expect(mockReportPlaybackPosition).toHaveBeenCalledTimes(2)
    },
  )

  it('waits for in-flight progress reports before reporting completion', async () => {
    const progress = Promise.withResolvers<void>()
    mockReportPlaybackPosition.mockReturnValueOnce(progress.promise)
    const { audio } = await startEpisode('ep-ended-after-progress')
    await act(async () => fireEvent.pause(audio))
    expect(mockReportPlaybackPosition).toHaveBeenCalledTimes(1)
    await act(async () => fireEvent(audio, new Event('ended')))
    expect(mockReportPlaybackPosition).toHaveBeenCalledTimes(1)
    await act(async () => progress.resolve())
    await waitFor(() => expect(mockReportPlaybackPosition).toHaveBeenCalledTimes(2))
    expect(mockReportPlaybackPosition).toHaveBeenLastCalledWith(
      'ep-ended-after-progress',
      expect.objectContaining({ completed: true, observed_at_ms: expect.any(Number) }),
    )
  })

  it('falls back to position 0 when fetchPlaybackPosition throws', async () => {
    let context: ReturnType<typeof usePodcastPlayer> | null = null
    mockFetchPlaybackPosition.mockRejectedValue(new Error('network error'))

    render(
      <AuthedWrapper>
        <CaptureContext onContext={value => (context = value)} />
      </AuthedWrapper>,
    )

    await act(async () => {
      context!.playEpisode(makeEpisode('ep-err'))
    })
    await act(async () => {})
    expect(mockFetchPlaybackPosition).toHaveBeenCalledWith('ep-err')
  })

  it('saves on seek, hidden and pagehide, skipping visible transitions', async () => {
    let context: ReturnType<typeof usePodcastPlayer> | null = null
    const { container } = render(
      <AuthedWrapper>
        <CaptureContext onContext={value => (context = value)} />
      </AuthedWrapper>,
    )

    const ep = makeEpisode('ep-hide')
    await act(async () => {
      context!.playEpisode(ep)
    })

    const audio = container.querySelector('audio')!
    Object.defineProperty(audio, 'paused', { get: () => false, configurable: true })

    await act(async () => fireEvent.seeked(audio))
    expect(mockReportPlaybackPosition).toHaveBeenCalledTimes(1)
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(mockReportPlaybackPosition).toHaveBeenCalledTimes(2)
    hidden.mockReturnValue(false)
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    hidden.mockRestore()
    expect(mockReportPlaybackPosition).toHaveBeenCalledTimes(2)
    await act(async () => {
      window.dispatchEvent(new Event('pagehide'))
    })
    await act(async () => {})

    expect(mockReportPlaybackPosition).toHaveBeenCalledTimes(3)
    expect(mockReportPlaybackPosition).toHaveBeenCalledWith(
      'ep-hide',
      expect.objectContaining({ completed: false, observed_at_ms: expect.any(Number) }),
    )
  })
})
