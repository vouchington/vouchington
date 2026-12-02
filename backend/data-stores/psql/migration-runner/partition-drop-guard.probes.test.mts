import { describe, expect, it } from 'vitest'
import { withCopyrightHistoryHoldScene } from '../../../test-helpers/copyright-history-hold-scene.mts'
import { withCopyrightLifecycleRebuildScene } from '../../../test-helpers/copyright-history-rebuild-scene.mts'
import { PARTITION_DROP_POLICIES } from '../config-driven/utils/partition-drop-policies.mts'
import type { QueryExecutor } from '../types.mts'
import { canRebuildHeldPartition } from './held-row-sources.mts'
import { getPartitionDropRefusal } from './partition-drop-guard.mts'
import { rebuildHeldMonthlyPartition } from './rebuild-held-monthly-partition.mts'

describe('monthly copyright history legal preservation', () => {
  it('uses case parties and the repeat account, excluding reviewer and unrelated holds', async () => {
    await withCopyrightHistoryHoldScene(async scene => {
      const lifecycle = () => scene.check('copyright_notice_lifecycle_changes')
      const repeat = () => scene.check('copyright_repeat_infringer_reviews')
      const clear = { preview: null, recheck: null }
      const blocked = { preview: 'legal-hold', recheck: 'legal-hold' }

      expect(await lifecycle()).toEqual(clear)
      expect(await repeat()).toEqual(clear)

      for (const party of ['unrelated', 'reviewer'] as const) {
        const hold = await scene.placeHold(party)
        expect(await lifecycle()).toEqual(clear)
        expect(await repeat()).toEqual(clear)
        await scene.releaseHold(hold)
      }

      for (const party of ['claimant', 'submitter', 'incident', 'placement'] as const) {
        const hold = await scene.placeHold(party)
        expect(await lifecycle()).toEqual(blocked)
        expect(await repeat()).toEqual(clear)
        await scene.releaseHold(hold)
        expect(await lifecycle()).toEqual(clear)
      }

      const accountHold = await scene.placeHold('repeat')
      expect(await repeat()).toEqual(blocked)
      expect(await lifecycle()).toEqual(clear)
      await scene.releaseHold(accountHold)
      expect(await repeat()).toEqual(clear)
    })
  })

  it('rebuilds around the held case without changing its legal activity clock', async () => {
    await withCopyrightLifecycleRebuildScene(async scene => {
      const { candidate, query, referenceDate } = scene
      const policy = PARTITION_DROP_POLICIES[candidate.table]!
      expect(canRebuildHeldPartition(candidate.table, policy)).toBe(true)
      await expect(getPartitionDropRefusal(query, candidate, policy, referenceDate)).resolves.toBe(
        'legal-hold',
      )
      const originalRows = await scene.readEvents()
      const originalClock = await scene.readLegalClock()
      expect(originalRows).toHaveLength(2)

      await expect(
        rebuildHeldMonthlyPartition(query, candidate, policy, referenceDate, 10),
      ).resolves.toBe('compacted')

      expect(await scene.readEvents()).toEqual(
        originalRows.filter(row => row.id === scene.heldEventId),
      )
      expect(await scene.readLegalClock()).toBe(originalClock)
      await scene.appendLegalEvent()
      expect(await scene.readLegalClock()).not.toBe(originalClock)
    })
  })

  it('rejects a changed parent clock even when the restored history rows match', async () => {
    await withCopyrightLifecycleRebuildScene(async scene => {
      const { candidate, query, referenceDate } = scene
      const policy = PARTITION_DROP_POLICIES[candidate.table]!
      const changeClock: QueryExecutor = async <Row extends Record<string, unknown>>(
        ...args: Parameters<QueryExecutor>
      ) => {
        const result = await query<Row>(...args)
        if (typeof args[0] === 'string' && args[0].includes('rebuildHeldPartition:attachChild')) {
          await scene.advanceLegalClock()
        }
        return result
      }
      await expect(
        rebuildHeldMonthlyPartition(changeClock, candidate, policy, referenceDate, 10),
      ).rejects.toThrow('changed a parent case legal clock')
    })
  })
})
