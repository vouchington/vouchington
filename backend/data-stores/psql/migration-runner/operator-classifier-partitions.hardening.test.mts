import { describe, expect, it, vi } from 'vitest'
import { captureScopedTestQueries } from '@voucha/test-helpers/query-capture'
import {
  beforePartitionStatement,
  createOperatorPartitionRaceSchema,
  readAttachedDefaults,
  withScopedPartitionOperator,
} from '@voucha/test-helpers/operator-partition-creation-race'
import {
  completePartitionRaceClassifierRun,
  createClassifierRangeRaceTables,
  editPartitionRaceTopic,
  invalidatePartitionRaceTopicReference,
  readPartitionRaceClassifierRange,
  seedSupersededPartitionRaceRun,
} from '@voucha/test-helpers/operator-partition-creation-fixtures'
import {
  expectedClassifierDefaultStatements,
  expectedClassifierSampleArms,
} from '@voucha/test-helpers/operator-classifier-statements'
import { CLASSIFIER_RESULT_TABLES } from './classifier-partition-catalog.mts'
import { parseClassifierPartitionRange } from './classifier-partition-range.mts'
import {
  createClassifierResultRange,
  guardAndCreateClassifierResultRange,
  guardAndRetireClassifierResultRange,
  retireClassifierResultRange,
} from './operator-classifier-partitions.mts'

const input = { fromDate: '2020-02-01', toDate: '2020-02-02' }
const { fromId, toId, nameSuffix } = parseClassifierPartitionRange(input)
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
    const maxDefaultRows = 17
    const statements = await captureScopedTestQueries(() =>
      guardAndCreateClassifierResultRange(
        beforePartitionStatement(operator, 'createClassifierResultRange:detach', () =>
          producer.commit(),
        ),
        { ...input, maxDefaultRows },
        referenceDate,
      ),
    )
    // An empty DEFAULT contributes no rows, so check its sampling arm even in this sparse fixture.
    const samples = statements.filter(statement =>
      statement.text.includes('assertDefaultsFitRange'),
    )
    expect(samples).toHaveLength(1)
    expect(samples[0]!.values).toEqual([maxDefaultRows + 1, fromId, toId])
    expect(samples[0]!.text).toContain(expectedClassifierSampleArms(CLASSIFIER_RESULT_TABLES))
    expect(
      statements.filter(statement =>
        statement.text.includes('createClassifierResultRange:newDefault'),
      ),
    ).toMatchObject(expectedClassifierDefaultStatements(CLASSIFIER_RESULT_TABLES))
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
    'defers retirement until a superseded run is complete when batch completion is %s',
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
      })
      const beginOperator = vi.fn<typeof begin>(begin)
      await withScopedPartitionOperator(beginOperator, async () => {
        await expect(retireClassifierResultRange(input, 30)).rejects.toThrow('pending runs')
      })
      expect(beginOperator).toHaveBeenCalledTimes(1)
      {
        await using operator = await begin()
        await expect(
          guardAndRetireClassifierResultRange(operator, input, 30, referenceDate),
        ).rejects.toThrow('pending runs')
      }
      {
        await using check = await begin()
        expect(await readPartitionRaceClassifierRange(check, fromId)).toEqual([
          { label: 'before', partition: `topic_classifier_results__${nameSuffix}` },
        ])
        await completePartitionRaceClassifierRun(check, fromId)
        await check.commit()
      }
      await withScopedPartitionOperator(begin, async () => {
        await retireClassifierResultRange(input, 30)
        await retireClassifierResultRange(input, 30)
      })
      await using check = await begin()
      expect(await readPartitionRaceClassifierRange(check, fromId)).toEqual([])
    },
  )
})
