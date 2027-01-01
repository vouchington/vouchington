import dns from 'node:dns'
import * as http from '@modules/utils/http'
import { getSiteUrl } from '@modules/utils'
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import {
  createTestWebsubSubscription,
  getTestWebsubSubscription,
  makeTestWebsubSubscriptionDue,
} from '@voucha/test-helpers/rss-feed-websub'
import { rssFeedWebsubConfig } from '../config.mts'
import { requestWebsubSubscription } from '../request-subscription.mts'
import { getWebsubDeliveryTarget } from '../subscriptions.mts'

function hubResponse(status: number) {
  return {
    response: new Response(null, { status }),
    responseSignal: new AbortController().signal,
  }
}

describe('requestWebsubSubscription', () => {
  let fetchWithTimeout: MockInstance<typeof http.fetchWithTimeout>
  let restoreConfig: () => void

  beforeEach(() => {
    vi.spyOn(dns.promises, 'lookup').mockResolvedValue([
      { address: '93.184.216.34', family: 4 },
    ] as never)
    fetchWithTimeout = vi.spyOn(http, 'fetchWithTimeout').mockResolvedValue(hubResponse(202))
    restoreConfig = overrideDynamicConfigFieldsForTest(rssFeedWebsubConfig, {
      is_enabled: true,
      lease_seconds: 3600,
    })
  })

  afterEach(() => {
    restoreConfig()
    vi.restoreAllMocks()
  })

  it('sends one form-encoded subscription request for a due subscription', async () => {
    const { rssFeedId, id, hubUrl, topicUrl } = await createTestWebsubSubscription()

    expect(await requestWebsubSubscription(id)).toBe('requested')
    expect(await requestWebsubSubscription(id)).toBe('skipped')

    expect(fetchWithTimeout).toHaveBeenCalledTimes(1)
    const options = fetchWithTimeout.mock.calls[0]![0]
    expect(options).toMatchObject({
      url: hubUrl,
      method: 'POST',
      resolvedAddresses: [{ address: '93.184.216.34', family: 4 }],
    })
    expect(Object.fromEntries(new URLSearchParams(options.body as string))).toEqual({
      'hub.mode': 'subscribe',
      'hub.topic': topicUrl,
      'hub.callback': getSiteUrl(`/api/v1/websub/subscriptions/${id}`),
      'hub.secret': (await getWebsubDeliveryTarget(id))!.secret,
      'hub.lease_seconds': '3600',
    })
    expect(await getTestWebsubSubscription(rssFeedId)).toMatchObject({
      attempt_count: 1,
      verified_at: null,
      last_error_message: null,
    })
  })

  it('records a hub failure and waits longer after each one', async () => {
    fetchWithTimeout.mockImplementation(async () => hubResponse(400))
    const { rssFeedId, id } = await createTestWebsubSubscription()
    const waits: number[] = []
    for (let attempt = 0; attempt < 2; attempt++) {
      await makeTestWebsubSubscriptionDue(id)
      expect(await requestWebsubSubscription(id)).toBe('failed')
      const row = await getTestWebsubSubscription(rssFeedId)
      expect(row?.last_error_message).toBeTruthy()
      waits.push(row!.next_attempt_at.getTime() - Date.now())
    }
    expect(waits[0]).toBeGreaterThan(10 * 60_000)
    expect(waits[1]).toBeGreaterThan(waits[0]! * 1.5)
  })

  it('never connects to a hub on a private address', async () => {
    const { rssFeedId, id } = await createTestWebsubSubscription({ hubUrl: 'https://10.0.0.1/hub' })
    expect(await requestWebsubSubscription(id)).toBe('failed')
    expect(fetchWithTimeout).not.toHaveBeenCalled()
    expect((await getTestWebsubSubscription(rssFeedId))?.last_error_message).toBeTruthy()
  })

  it('sends nothing and leaves the subscription due while the feature is off', async () => {
    onConfigOff()
    const { rssFeedId, id } = await createTestWebsubSubscription()
    expect(await requestWebsubSubscription(id)).toBe('skipped')
    expect(fetchWithTimeout).not.toHaveBeenCalled()
    expect((await getTestWebsubSubscription(rssFeedId))?.attempt_count).toBe(0)
  })

  function onConfigOff() {
    restoreConfig()
    restoreConfig = overrideDynamicConfigFieldsForTest(rssFeedWebsubConfig, { is_enabled: false })
  }
})
