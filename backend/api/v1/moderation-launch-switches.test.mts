import { randomUUID } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createTestUser } from '@voucha/test-helpers'
import { createRequest } from '@voucha/test-helpers/api/server'
import { useFeatureFlags } from '@voucha/test-helpers/feature-flags'
import { background } from '@queues/background/queues'
import { isFeatureFlagEnabled } from '@services/feature-flags'
import { enqueueReportIntegrityCheck } from '@services/moderation-reports/integrity'
import {
  attachEnabledPostClaims,
  attachEnabledReportClaims,
} from '../../services/moderation-claims/enabled.mts'
import { processBackfillReportIntegrity } from '../../workers/vote-aggregation/processors/report-integrity.mts'

describe('moderation launch switches at their default', () => {
  async function signIn() {
    const administrator = await createTestUser({ administrator: true })
    const request = createRequest()
    await request.authenticateAs(administrator)
    return request
  }

  it('releases no transparency counts', async () => {
    const request = await signIn()
    const response = await request.get('/api/v1/moderation-transparency?range=7d').expect(200)
    expect(response.body).toEqual({ range: '7d', buckets: [] })
  })

  it.each(['posts', 'reports'])('answers 404 for %s claim routes', async item => {
    const request = await signIn()
    const path = `/api/v1/communities/${randomUUID()}/${item}/${randomUUID()}/claim`
    await request.put(path).expect(404)
    await request.delete(path).expect(404)
  })

  it('reads every queue entry as unclaimed', async () => {
    const entries = [{ id: randomUUID() }]
    await expect(attachEnabledPostClaims(entries)).resolves.toEqual([
      { ...entries[0], claim: null },
    ])
    await expect(attachEnabledReportClaims(entries)).resolves.toEqual([
      { ...entries[0], claim: null },
    ])
  })

  it('backfills no report-integrity checks', async () => {
    await expect(processBackfillReportIntegrity({})).resolves.toEqual({ enqueued: 0 })
  })
})

const checkOf = (entityId: string) =>
  expect.arrayContaining([expect.objectContaining({ entityId })])
const addedData = (add: { mock: { calls: unknown[][] } }) => add.mock.calls.map(call => call[1])

describe('report-integrity detection on a new report', () => {
  afterEach(() => vi.restoreAllMocks())

  it('enqueues no check while detection is off', async () => {
    const add = vi.spyOn(background, 'add')
    const entityId = randomUUID()

    enqueueReportIntegrityCheck('user', entityId)
    await isFeatureFlagEnabled('reportIntegrityDetection')
    await new Promise<void>(resolve => {
      setImmediate(resolve)
    })

    expect(addedData(add)).not.toEqual(checkOf(entityId))
  })
})

describe('report-integrity detection switched on', () => {
  useFeatureFlags('reportIntegrityDetection')
  afterEach(() => vi.restoreAllMocks())

  it('enqueues the check', async () => {
    const add = vi.spyOn(background, 'add')
    const entityId = randomUUID()

    enqueueReportIntegrityCheck('user', entityId)

    await vi.waitFor(() => expect(addedData(add)).toEqual(checkOf(entityId)))
  })
})
