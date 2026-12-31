import '@/test-helpers/next-navigation.mock-support'
import { act, renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import onError from '@/lib/on-error'
import { useModQueuePostActions } from '../use-mod-queue-post-actions'
import { useModQueueReportActions } from '../use-mod-queue-report-actions'

vi.mock(import('@/lib/on-error'), () => ({ default: vi.fn<VitestLooseMock>() }))
const { request } = vi.hoisted(() => ({ request: vi.fn<VitestLooseMock>() }))
vi.mock(import('@/lib/api/client/mod-queue-actions'), () => ({
  claimCommunityPendingPost: request,
  releaseCommunityPendingPost: request,
  escalateCommunityPendingPost: request,
  deEscalateCommunityPendingPost: request,
  claimCommunityModerationReport: request,
  releaseCommunityModerationReport: request,
  escalateCommunityModerationReport: request,
  deEscalateCommunityModerationReport: request,
}))

describe.each([
  { kind: 'post', useActions: useModQueuePostActions },
  { kind: 'report', useActions: useModQueueReportActions },
])('$kind queue', ({ useActions }) => {
  for (const action of [
    'handleClaim',
    'handleRelease',
    'handleEscalate',
    'handleDeEscalate',
  ] as const) {
    it.each([
      { first: 'a', pending: 'b', fails: false },
      { first: 'b', pending: 'a', fails: false },
      { first: 'a', pending: 'b', fails: true },
      { first: 'b', pending: 'a', fails: true },
    ] as const)(
      `${action} keeps $pending busy when $first settles first (fails=$fails)`,
      async ({ first, pending, fails }) => {
        const gates = { a: Promise.withResolvers<void>(), b: Promise.withResolvers<void>() }
        request
          .mockReset()
          .mockResolvedValue(undefined)
          .mockReturnValueOnce(gates.a.promise)
          .mockReturnValueOnce(gates.b.promise)
        const notify = vi.fn<VitestLooseMock>()
        const { result } = renderHook(() =>
          useActions({
            communitySlug: 'garden',
            onClaimToggle: notify,
            onEscalateToggle: notify,
          }),
        )

        act(() => {
          void result.current[action]('a')
        })
        act(() => {
          void result.current[action]('b')
        })
        expect(request.mock.calls).toEqual([
          ['garden', 'a'],
          ['garden', 'b'],
        ])

        vi.mocked(onError).mockClear()
        await act(async () => {
          if (fails) gates[first].reject(new Error('offline'))
          else gates[first].resolve()
        })
        expect(onError).toHaveBeenCalledTimes(fails ? 1 : 0)
        expect(notify).toHaveBeenCalledTimes(fails ? 0 : 1)
        act(() => {
          void result.current[action](pending)
        })
        expect(request).toHaveBeenCalledTimes(2)
        await act(() => result.current[action](first))
        expect(request).toHaveBeenNthCalledWith(3, 'garden', first)
        await act(async () => {
          gates[pending].resolve()
        })
        expect(notify.mock.calls.at(-1)?.[0]).toBe(pending)
      },
    )
  }
})
