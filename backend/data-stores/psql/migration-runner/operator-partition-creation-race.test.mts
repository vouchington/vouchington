import { describe, expect, it } from 'vitest'
import {
  beforePartitionStatement,
  createClassifierRangeRaceTables,
  createExportRangeRaceTables,
  createOperatorPartitionRaceSchema,
  readAttachedDefaults,
} from '@voucha/test-helpers/operator-partition-creation-race'
import { CLASSIFIER_RESULT_TABLES } from './classifier-partition-catalog.mts'
import { parseClassifierPartitionRange } from './classifier-partition-range.mts'
import { guardAndCreateClassifierResultRange } from './operator-classifier-partitions.mts'
import { guardAndCreateUserDataRequestRange } from './operator-user-data-request-partitions.mts'

const input = { fromDate: '2020-02-01', toDate: '2020-02-02' }
const { fromId, nameSuffix } = parseClassifierPartitionRange(input)
const referenceDate = new Date('2026-10-23T00:00:00.000Z')
const exportTables = ['user_data_request_attempts', 'user_data_requests']

describe('partition creation with concurrent writes', () => {
  it('seals classifier DEFAULTs while a topic write is open and preserves the result FKs', async () => {
    const begin = await createOperatorPartitionRaceSchema()
    {
      await using setup = await begin()
      await createClassifierRangeRaceTables(setup)
      await setup(
        '/* testPartitionRace:insertTopic */ INSERT INTO topics (id, label) VALUES ($1, $2)',
        [fromId, 'before'],
      )
      await setup(
        '/* testPartitionRace:insertCandidate */ INSERT INTO classifier_decision_batch_candidates (batch_id) VALUES ($1)',
        [fromId],
      )
      await setup(
        '/* testPartitionRace:insertResult */ INSERT INTO topic_classifier_results (batch_id, topic_id) VALUES ($1, $1)',
        [fromId],
      )
      await setup.commit()
    }

    await using producer = await begin()
    await producer(
      '/* testPartitionRace:updateTopic */ UPDATE topics SET label = $2 WHERE id = $1',
      [fromId, 'during'],
    )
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
    const { rows } = await check(
      `
      /* testPartitionRace:readClassifierRange */ SELECT t.label, c.relname AS partition
      FROM topic_classifier_results result
      JOIN topics t ON t.id = result.topic_id
      JOIN pg_class c ON c.oid = result.tableoid
      WHERE result.batch_id = $1`,
      [fromId],
    )
    expect(rows).toEqual([
      { label: 'during', partition: `topic_classifier_results__${nameSuffix}` },
    ])
    await expect(
      check(
        '/* testPartitionRace:checkTopicFk */ UPDATE topic_classifier_results SET topic_id = uuidv7() WHERE batch_id = $1',
        [fromId],
      ),
    ).rejects.toMatchObject({ code: '23503' })
  })

  it.each([
    { stage: 'createAttempts', status: 'created' },
    { stage: 'attachAttempts', status: '23514' },
  ])('preserves a concurrent export attempt at $stage', async ({ stage, status }) => {
    const begin = await createOperatorPartitionRaceSchema()
    {
      await using setup = await begin()
      await createExportRangeRaceTables(setup)
      await setup(
        '/* testPartitionRace:insertRequest */ INSERT INTO user_data_requests (id, user_id, requested_by_id) VALUES ($1, $1, $1)',
        [fromId],
      )
      await setup.commit()
    }

    {
      await using operator = await begin()
      const create = guardAndCreateUserDataRequestRange(
        beforePartitionStatement(operator, `createUserDataRequestRange:${stage}`, async () => {
          await using producer = await begin()
          await producer(
            `/* testPartitionRace:writerBudget */ SET LOCAL statement_timeout = '1000ms'`,
          )
          await producer(
            '/* testPartitionRace:updateRequest */ UPDATE user_data_requests SET processing_attempts = 1 WHERE id = $1',
            [fromId],
          )
          await producer(
            `/* testPartitionRace:insertAttempt */ INSERT INTO user_data_request_attempts (request_id, processing_attempt_id)
            VALUES ($1, $1)`,
            [fromId],
          )
          await producer.commit()
        }),
        input,
      )
      const result = await create
        .then(async () => {
          await operator.commit()
          return 'created'
        })
        .catch((err: unknown) => {
          if (err instanceof Error && 'code' in err && err.code === '23514') return err.code
          throw err
        })
      expect(result).toBe(status)
    }
    if (status === '23514') {
      await using retry = await begin()
      await guardAndCreateUserDataRequestRange(retry, input)
      await retry.commit()
    }

    await using check = await begin()
    expect(await readAttachedDefaults(check, exportTables)).toEqual(exportTables)
    const { rows } = await check(
      `
      /* testPartitionRace:readExportRange */ SELECT request.processing_attempts, attempt.processing_attempt_id, claim.request_id,
        child.relname AS partition
      FROM user_data_requests request
      JOIN user_data_request_attempts attempt ON attempt.request_id = request.id
      JOIN active_user_data_request_claims claim ON claim.request_id = request.id
      JOIN pg_class child ON child.oid = attempt.tableoid
      WHERE request.id = $1`,
      [fromId],
    )
    expect(rows).toEqual([
      {
        processing_attempts: 1,
        processing_attempt_id: fromId,
        request_id: fromId,
        partition: `user_data_request_attempts__${nameSuffix}`,
      },
    ])
    await expect(
      check(
        '/* testPartitionRace:checkExportFk */ UPDATE user_data_request_attempts SET request_id = uuidv7() WHERE request_id = $1',
        [fromId],
      ),
    ).rejects.toMatchObject({ code: '23503' })
  })
})
