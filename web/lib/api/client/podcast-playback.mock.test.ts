import { beforeEach, describe, expect, it, vi } from 'vitest'
import { reportPlaybackPosition, fetchPlaybackPosition } from './podcast-playback'

const { mockFetch, mockGet } = vi.hoisted(() => ({
  mockFetch: vi.fn<VitestLooseMock>(),
  mockGet: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('./auth-recovery-fetch'), () => ({ authRecoveryFetch: mockFetch }))

vi.mock(
  import('./instance'),
  () =>
    ({
      clientApi: {
        get: mockGet,
      },
    }) as unknown as typeof import('./instance'),
)

describe('podcast-playback client api helpers', () => {
  beforeEach(() => {
    mockFetch.mockReset()
    mockGet.mockReset()
    mockFetch.mockResolvedValue(new Response())
    mockGet.mockResolvedValue({ playback_position: null })
  })

  describe('reportPlaybackPosition', () => {
    it('sends the encoded episode position as a keepalive PUT', async () => {
      const body = {
        playback_session_id: crypto.randomUUID(),
        sequence: 1,
        position_seconds: 42.5,
        completed: true,
      }
      await reportPlaybackPosition('uuid/with/slashes', body)
      expect(mockFetch).toHaveBeenCalledWith(
        '/api/v1/podcast-episodes/uuid%2Fwith%2Fslashes/playback-position',
        expect.objectContaining({
          method: 'PUT',
          keepalive: true,
          signal: expect.any(AbortSignal),
          body: JSON.stringify(body),
        }),
      )
    })

    it('rejects unsuccessful writes', async () => {
      mockFetch.mockResolvedValueOnce(new Response(null, { status: 500 }))
      await expect(
        reportPlaybackPosition('ep', {
          playback_session_id: crypto.randomUUID(),
          sequence: 1,
          position_seconds: 1,
        }),
      ).rejects.toThrow('500')
    })
  })

  describe('fetchPlaybackPosition', () => {
    it('calls GET /api/v1/podcast-episodes/:id/playback-position', async () => {
      await fetchPlaybackPosition('episode-uuid-2')
      expect(mockGet).toHaveBeenCalledWith(
        '/api/v1/podcast-episodes/episode-uuid-2/playback-position',
      )
    })

    it('returns null when playback_position is null', async () => {
      mockGet.mockResolvedValue({ playback_position: null })
      const result = await fetchPlaybackPosition('ep-1')
      expect(result).toBeNull()
    })

    it('returns the position object when present', async () => {
      const pos = { position_seconds: 99.9, completed_at: null }
      mockGet.mockResolvedValue({ playback_position: pos })
      const result = await fetchPlaybackPosition('ep-2')
      expect(result).toEqual(pos)
    })

    it('encodes the episode id in the URL', async () => {
      await fetchPlaybackPosition('uuid/with/slashes')
      expect(mockGet).toHaveBeenCalledWith(
        '/api/v1/podcast-episodes/uuid%2Fwith%2Fslashes/playback-position',
      )
    })
  })
})
