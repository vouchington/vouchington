import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { referralClickInboxSummary } from '@/test-helpers/components/notifications/inbox-summary-fixture'
import { reportUnreadCount } from './unread-event'
import { reportNotificationChange } from './notification-changes'
import { createInboxStore } from './inbox-store'

const loadFailureMessage = 'Failed to load notifications.'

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

  it.each(['worker', 'tab'])('orders %s counts around the mark-all refresh', async source => {
    const serviceWorker = new EventTarget()
    vi.stubGlobal('navigator', { serviceWorker })
    const channel = new EventTarget()
    vi.stubGlobal(
      'BroadcastChannel',
      class {
        addEventListener(name: string, listener: EventListener) {
          channel.addEventListener(name, listener)
        }
        postMessage() {}
        close() {}
      },
    )
    const store = createInboxStore('viewer', loadFailureMessage)
    const cleared = { ...store.getInboxSnapshot().summary, unread_count_observed_at_us: 20 }
    getSummary.mockResolvedValue(cleared)
    onTestFinished(store.subscribeInboxStore(vi.fn<() => void>()))
    await store.refreshInboxStore()
    function deliver(observedAtUs: number, count: number) {
      const target = source === 'worker' ? serviceWorker : channel
      target.dispatchEvent(
        new MessageEvent('message', {
          data: { type: 'voucha:unread', userId: 'viewer', count, capped: false, observedAtUs },
        }),
      )
    }
    deliver(10, 4)
    expect(store.getInboxSnapshot().summary.unread_count).toBe(0)
    deliver(30, 1)
    deliver(30, 2)
    expect(store.getInboxSnapshot().summary.unread_count).toBe(1)
  })

  it('broadcasts the page receipt to a second tab before delayed pushes arrive', async () => {
    const serviceWorker = new EventTarget()
    vi.stubGlobal('navigator', { serviceWorker })
    const messages: unknown[] = []
    const channels: EventTarget[] = []
    vi.stubGlobal(
      'BroadcastChannel',
      class extends EventTarget {
        constructor() {
          super()
          channels.push(this)
        }
        postMessage(data: unknown) {
          messages.push(data)
          for (const channel of channels) {
            if (channel !== this) channel.dispatchEvent(new MessageEvent('message', { data }))
          }
        }
        close() {}
      },
    )
    const first = createInboxStore('viewer', loadFailureMessage)
    const second = createInboxStore('viewer', loadFailureMessage)
    const initial = {
      ...first.getInboxSnapshot().summary,
      unread_count: 4,
      unread_count_observed_at_us: 10,
    }
    getSummary.mockResolvedValue(initial)
    onTestFinished(first.subscribeInboxStore(vi.fn<() => void>()))
    onTestFinished(second.subscribeInboxStore(vi.fn<() => void>()))
    await first.refreshInboxStore()
    expect(second.getInboxSnapshot().summary.unread_count).toBe(4)
    reportUnreadCount('other', { ...initial, unread_count_observed_at_us: 99 })
    reportUnreadCount('viewer', { ...initial, unread_count: 0, unread_count_observed_at_us: 20 })
    expect(messages.at(-1)).toEqual({ count: 0, capped: false, observedAtUs: 20 })
    function push(observedAtUs: number) {
      serviceWorker.dispatchEvent(
        new MessageEvent('message', {
          data: {
            type: 'voucha:unread',
            userId: 'viewer',
            count: 1,
            capped: false,
            observedAtUs,
          },
        }),
      )
    }
    push(15)
    expect(second.getInboxSnapshot().summary.unread_count).toBe(0)
    push(25)
    expect(second.getInboxSnapshot().summary.unread_count).toBe(1)
  })

  it('keeps a pending preview and the newer pushed count when its rows arrive', async () => {
    const serviceWorker = new EventTarget()
    vi.stubGlobal('navigator', { serviceWorker })
    const store = createInboxStore('preview-viewer', loadFailureMessage)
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
        data: {
          type: 'voucha:unread',
          userId: 'preview-viewer',
          count: 99,
          capped: true,
          observedAtUs: 2,
        },
      }),
    )
    const count = { unread_count_observed_at_us: 2, unread_count: 99, unread_count_capped: true }
    expect(store.getInboxSnapshot()).toMatchObject({ loading: true, summary: count })
    pending.resolve(preview)
    await request
    expect(store.getInboxSnapshot()).toEqual({ loading: false, summary: { ...preview, ...count } })
    expect(getSummary).toHaveBeenCalledTimes(2)
  })

  it('applies a page deletion only once to the matching viewer’s unread preview', async () => {
    const store = createInboxStore('viewer', loadFailureMessage)
    getSummary.mockResolvedValue(
      referralClickInboxSummary(['first', 'second'], {
        unread_count: 2,
        unread_count_capped: false,
      }),
    )
    const stop = store.subscribeInboxStore(vi.fn<() => void>())
    onTestFinished(stop)
    await store.refreshInboxStore()
    reportNotificationChange('other', { kind: 'deleted', id: 'first', wasUnread: true })
    reportNotificationChange('viewer', { kind: 'deleted', id: 'read', wasUnread: false })
    expect(store.getInboxSnapshot().summary.unread_count).toBe(2)
    reportNotificationChange('viewer', { kind: 'deleted', id: 'first', wasUnread: true })
    reportNotificationChange('viewer', { kind: 'deleted', id: 'first', wasUnread: true })
    const summary = store.getInboxSnapshot().summary
    expect(summary.unread_count).toBe(1)
    expect(summary.results.map(row => row.id)).toEqual(['second'])
    expect(Object.keys(summary.notifications)).toEqual(['second'])
  })

  it('removes a queued row again after a server refresh restores it', async () => {
    const store = createInboxStore('viewer', loadFailureMessage)
    const preview = referralClickInboxSummary('queued', {
      unread_count: 1,
      unread_count_capped: false,
    })
    getSummary.mockResolvedValue(preview)
    onTestFinished(store.subscribeInboxStore(vi.fn<() => void>()))
    await store.refreshInboxStore()
    const remove = () =>
      reportNotificationChange('viewer', { kind: 'deleted', id: 'queued', wasUnread: true })
    remove()
    expect(store.getInboxSnapshot().summary.unread_count).toBe(0)
    getSummary.mockResolvedValue({ ...preview, unread_count_observed_at_us: 2 })
    await store.refreshInboxStore()
    expect(store.getInboxSnapshot().summary).toMatchObject({
      unread_count: 1,
      results: [{ id: 'queued' }],
    })
    remove()
    expect(store.getInboxSnapshot().summary).toMatchObject({ unread_count: 0, results: [] })
  })

  it('counts duplicate deletes only once when the preview is partial', async () => {
    const store = createInboxStore('viewer', loadFailureMessage)
    getSummary.mockResolvedValue(
      referralClickInboxSummary('first', { unread_count: 4, unread_count_capped: false }),
    )
    onTestFinished(store.subscribeInboxStore(vi.fn<() => void>()))
    await store.refreshInboxStore()
    for (const id of ['first', 'other', 'first']) {
      reportNotificationChange('viewer', { kind: 'deleted', id, wasUnread: true })
    }
    expect(store.getInboxSnapshot().summary.unread_count).toBe(2)
  })

  it('does not treat an older preview as complete after a newer count of the same size', async () => {
    const store = createInboxStore('viewer', loadFailureMessage)
    const preview = referralClickInboxSummary('old', {
      unread_count: 1,
      unread_count_capped: false,
    })
    getSummary.mockResolvedValue(preview)
    onTestFinished(store.subscribeInboxStore(vi.fn<() => void>()))
    await store.refreshInboxStore()
    reportNotificationChange('viewer', { kind: 'deleted', id: 'absent', wasUnread: true })
    expect(store.getInboxSnapshot().summary.unread_count).toBe(1)
    reportUnreadCount('viewer', { ...preview, unread_count_observed_at_us: 2 })
    reportNotificationChange('viewer', { kind: 'deleted', id: 'new', wasUnread: true })
    expect(store.getInboxSnapshot().summary).toMatchObject({
      unread_count: 0,
      results: [],
    })
    expect(Object.keys(store.getInboxSnapshot().summary.notifications)).toEqual([])
  })

  it('reports an unexpected background failure without a toast', async () => {
    const failure = new Error('unavailable')
    getSummary.mockRejectedValueOnce(failure)
    await createInboxStore('viewer', loadFailureMessage).refreshInboxStore(
      new AbortController().signal,
    )
    expect(report).toHaveBeenCalledExactlyOnceWith(failure)
    expect(onError).not.toHaveBeenCalled()
  })

  it.each(['AbortError', 'TimeoutError'])('ignores %s from a background request', async name => {
    getSummary.mockRejectedValueOnce(new DOMException('cancelled', name))
    await createInboxStore('viewer', loadFailureMessage).refreshInboxStore(
      new AbortController().signal,
    )
    expect(report).not.toHaveBeenCalled()
    expect(onError).not.toHaveBeenCalled()
  })
})
