import { act, renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { navMockModule } from '@/test-helpers/next-navigation-mock'
import { useModQueuePostActions } from '../use-mod-queue-post-actions'
import { useModQueueReportActions } from '../use-mod-queue-report-actions'

const api = vi.hoisted(() => ({
  claim: vi.fn<VitestLooseMock>(),
  release: vi.fn<VitestLooseMock>(),
  escalate: vi.fn<VitestLooseMock>(),
  deEscalate: vi.fn<VitestLooseMock>(),
  discuss: vi.fn<VitestLooseMock>(),
  error: vi.fn<VitestLooseMock>(),
}))

vi.mock(
  import('next/navigation'),
  () => navMockModule as unknown as typeof import('next/navigation'),
)
vi.mock(import('@/lib/on-error'), () => ({ default: api.error }))
vi.mock(import('@/lib/api/client/mod-queue-actions'), () => ({
  claimCommunityPendingPost: api.claim,
  claimCommunityModerationReport: api.claim,
  releaseCommunityPendingPost: api.release,
  releaseCommunityModerationReport: api.release,
  escalateCommunityPendingPost: api.escalate,
  escalateCommunityModerationReport: api.escalate,
  deEscalateCommunityPendingPost: api.deEscalate,
  deEscalateCommunityModerationReport: api.deEscalate,
  openModInternalThreadForPost: api.discuss,
  openModInternalThreadForReport: api.discuss,
}))

describe.each([
  ['posts', useModQueuePostActions],
  ['reports', useModQueueReportActions],
] as const)('%s queue', (_, useActions) => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  function renderActions() {
    return renderHook(() => useActions({ communitySlug: 'test' })).result
  }

  it.each([
    ['handleClaim', api.claim, 'claims', 0, false],
    ['handleClaim', api.claim, 'claims', 1, false],
    ['handleClaim', api.claim, 'claims', 1, true],
    ['handleRelease', api.release, 'claims', 1, false],
    ['handleEscalate', api.escalate, 'escalations', 0, false],
    ['handleDeEscalate', api.deEscalate, 'escalations', 1, false],
    ['handleDiscuss', api.discuss, 'discussions', 1, false],
  ] as const)(
    '%s keeps the other row busy after settlement (case %#)',
    async (handler, client, field, first, fails) => {
      const result = renderActions()
      const a = Promise.withResolvers<unknown>()
      const b = Promise.withResolvers<unknown>()
      client.mockReturnValueOnce(a.promise).mockReturnValueOnce(b.promise)
      let requests: Promise<void>[] = []
      act(() => {
        requests = [result.current[handler]('a'), result.current[handler]('b')]
      })
      expect(result.current[field].has('a')).toBe(true)
      expect(result.current[field].has('b')).toBe(true)
      const remaining = first === 0 ? 'b' : 'a'
      await act(async () => {
        const request = first === 0 ? a : b
        if (fails) request.reject(new Error('failed'))
        else request.resolve({ conversation: { id: 'thread' } })
        await requests[first]
      })
      await act(() => result.current[handler](remaining))
      expect(client).toHaveBeenCalledTimes(2)
      expect([...result.current[field].keys()]).toEqual([remaining])
      expect(api.error).toHaveBeenCalledTimes(fails ? 1 : 0)
      await act(async () => {
        const response = { conversation: { id: 'thread' } }
        if (first === 0) b.resolve(response)
        else a.resolve(response)
        await Promise.all(requests)
      })
      expect(result.current[field].size).toBe(0)
    },
  )

  it('allows a claim and escalation together on one row', async () => {
    const result = renderActions()
    const claim = Promise.withResolvers<void>()
    const escalation = Promise.withResolvers<void>()
    api.claim.mockReturnValueOnce(claim.promise)
    api.escalate.mockReturnValueOnce(escalation.promise)
    let requests: Promise<void>[] = []
    act(() => {
      requests = [result.current.handleClaim('a'), result.current.handleEscalate('a')]
    })
    expect(result.current.claims.has('a')).toBe(true)
    expect(result.current.escalations.has('a')).toBe(true)
    await act(async () => {
      claim.resolve()
      await requests[0]
    })
    expect(result.current.claims.has('a')).toBe(false)
    expect(result.current.escalations.has('a')).toBe(true)
    await act(async () => {
      escalation.resolve()
      await requests[1]
    })
  })
})
