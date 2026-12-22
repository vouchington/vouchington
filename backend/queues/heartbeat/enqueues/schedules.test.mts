import { describe, expect, it } from 'vitest'
import { scheduledJobManifest, upsertSchedules } from './schedules.mts'

describe('heartbeat schedules', () => {
  it('registers the five-minute GlideMQ metrics publisher', async () => {
    expect(scheduledJobManifest.jobs).toMatchObject([
      { schedulerId: 'publish-glidemq-stats', repeat: { every: 300_000 } },
    ])
    await expect(upsertSchedules()).resolves.toBeUndefined()
  })
})
