import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { referralClickInboxSummary } from '@/test-helpers/components/notifications/inbox-summary-fixture'
import { createInboxStore } from './inbox-store'

const { getSummary, report, onError } = vi.hoisted(() => ({
  getSummary: vi.fn<VitestLooseMock>(),
  report: vi.fn<(error: unknown) => void>(),
  onError: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/api/client/my'), () => ({
  getMyUnreadNotificationsSummaryClient: getSummary,
}))
vi.mock(import('@/lib/api/client/report-error'), () => ({ reportClientError: report }))
vi.mock(import('@/lib/on-error'), () => ({ default: onError }))

describe('inbox store', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.clearAllMocks()
  })

  it('keeps a pending preview and the newer pushed count when its rows arrive', async () => {
    const serviceWorker = new EventTarget()
    vi.stubGlobal('navigator', { serviceWorker })
    const store = createInboxStore('preview-viewer')
    const preview = referralClickInboxSummary('new-row', {
      unread_count: 1,
      unread_count_capped: false,
    })
    const pending = Promise.withResolvers<typeof preview>()
    getSummary
      .mockResolvedValueOnce(store.getInboxSnapshot().summary)
      .mockReturnValueOnce(pending.promise)
    onTestFinished(store.subscribeInboxStore(vi.fn<() => void>()))
    await Promise.resolve()
    const request = store.refreshInboxStore()
    serviceWorker.dispatchEvent(
      new MessageEvent('message', {
        data: { type: 'voucha:unread', userId: 'preview-viewer', count: 99, capped: true },
      }),
    )
    const count = { unread_count: 99, unread_count_capped: true }
    expect(store.getInboxSnapshot()).toMatchObject({ loading: true, summary: count })
    pending.resolve(preview)
    await request
    expect(store.getInboxSnapshot()).toEqual({ loading: false, summary: { ...preview, ...count } })
    expect(getSummary).toHaveBeenCalledTimes(2)
  })

  it('reports an unexpected background failure without a toast', async () => {
    const failure = new Error('unavailable')
    getSummary.mockRejectedValueOnce(failure)
    await createInboxStore('viewer').refreshInboxStore(new AbortController().signal)
    expect(report).toHaveBeenCalledExactlyOnceWith(failure)
    expect(onError).not.toHaveBeenCalled()
  })

  it.each(['AbortError', 'TimeoutError'])('ignores %s from a background request', async name => {
    getSummary.mockRejectedValueOnce(new DOMException('cancelled', name))
    await createInboxStore('viewer').refreshInboxStore(new AbortController().signal)
    expect(report).not.toHaveBeenCalled()
    expect(onError).not.toHaveBeenCalled()
  })
})
