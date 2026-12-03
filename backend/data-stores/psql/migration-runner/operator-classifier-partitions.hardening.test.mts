import { describe, expect, it } from 'vitest'
import {
  beforePartitionStatement,
  createOperatorPartitionRaceSchema,
  readAttachedDefaults,
  withScopedPartitionOperator,
} from '@voucha/test-helpers/operator-partition-creation-race'
import {
  createClassifierRangeRaceTables,
  editPartitionRaceTopic,
  invalidatePartitionRaceTopicReference,
  readPartitionRaceClassifierRange,
  seedSupersededPartitionRaceRun,
} from '@voucha/test-helpers/operator-partition-creation-fixtures'
import { CLASSIFIER_RESULT_TABLES } from './classifier-partition-catalog.mts'
import { parseClassifierPartitionRange } from './classifier-partition-range.mts'
import {
  createClassifierResultRange,
  guardAndCreateClassifierResultRange,
  retireClassifierResultRange,
} from './operator-classifier-partitions.mts'

const input = { fromDate: '2020-02-01', toDate: '2020-02-02' }
const { fromId, nameSuffix } = parseClassifierPartitionRange(input)
const referenceDate = new Date('2026-10-23T00:00:00.000Z')

describe('partition creation with concurrent writes', () => {
  it('seals classifier DEFAULTs while a topic write is open and preserves the result FKs', async () => {
    const begin = await createOperatorPartitionRaceSchema()
    {
      await using setup = await begin()
      await createClassifierRangeRaceTables(setup, fromId)
      await setup.commit()
    }

    await using producer = await begin()
    await editPartitionRaceTopic(producer, fromId)
    await using operator = await begin()
    await guardAndCreateClassifierResultRange(
      beforePartitionStatement(operator, 'createClassifierResultRange:detach', () =>
        producer.commit(),
      ),
      input,
      referenceDate,
    )
    await operator.commit()

    await using check = await begin()
    expect(await readAttachedDefaults(check, CLASSIFIER_RESULT_TABLES)).toEqual(
      CLASSIFIER_RESULT_TABLES.toSorted(),
    )
    const rows = await readPartitionRaceClassifierRange(check, fromId)
    expect(rows).toEqual([
      { label: 'during', partition: `topic_classifier_results__${nameSuffix}` },
    ])
    await expect(invalidatePartitionRaceTopicReference(check, fromId)).rejects.toMatchObject({
      code: '23503',
    })
  })

  it.each([false, true])(
    'keeps an unfinished superseded run with a batch whose completion is %s',
    async batchCompleted => {
      const begin = await createOperatorPartitionRaceSchema()
      {
        await using setup = await begin()
        await createClassifierRangeRaceTables(setup, fromId)
        await seedSupersededPartitionRaceRun(setup, fromId, batchCompleted)
        await setup.commit()
      }
      await withScopedPartitionOperator(begin, async () => {
        await expect(
          createClassifierResultRange({ fromDate: '2020-01-01', toDate: '2020-01-02' }),
        ).rejects.toThrow('outside the requested range')
        await createClassifierResultRange(input)
        await createClassifierResultRange(input)
        await expect(retireClassifierResultRange(input, 30)).rejects.toThrow('pending runs')
      })
      await using check = await begin()
      expect(await readPartitionRaceClassifierRange(check, fromId)).toEqual([
        { label: 'before', partition: `topic_classifier_results__${nameSuffix}` },
      ])
    },
  )
})
