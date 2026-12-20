import { describe, expect, it } from 'vitest'
import contracts from '../../api-contracts/v1/request-contracts.json' with { type: 'json' }
import { ANALYTICS_BATCH_LIMIT } from './analytics-event.mts'

describe('analytics event contract', () => {
  it('caps the web queue at the batch size accepted by the events contract', () => {
    const { events } = contracts.operations['POST:/api/v1/events'].body.properties
    expect(ANALYTICS_BATCH_LIMIT).toBe(events.maxItems)
  })
})
