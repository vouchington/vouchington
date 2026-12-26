import { randomUUID } from 'node:crypto'

import { describe, expect, it, onTestFinished } from 'vitest'
import {
  answerPostgresReadsForTest,
  rejectNextPostgresTransactionForTest,
  TestPostgresDeadlock,
} from '@voucha/test-helpers/injected-failures'
import { createTestUser } from '@voucha/test-helpers/entities/users'
import { observeTestPostgresQueryPools } from '@voucha/test-helpers/postgres-query-pool-observer'
import { createDataRequest } from './create.mts'
import { createDataRequestOrConflict } from './create-or-conflict.mts'
import { getLatestDataRequest } from './get.mts'
import { markDataRequestFailed } from './complete.mts'

describe('createDataRequestOrConflict', () => {
  it('returns conflict when insert races and hits active unique index (23505)', async () => {
    const subject = await createTestUser()
    const existing = await createDataRequest(subject.id, subject.id)
    onTestFinished(answerPostgresReadsForTest('/* getLatestDataRequest */', [[]]))

    const { pools, result } = await observeTestPostgresQueryPools(
      '/* getLatestDataRequest */',
      () => createDataRequestOrConflict(subject.id, subject.id),
    )

    expect(result).toEqual({ type: 'conflict', existing })
    // The winner has just committed, so the follow-up read must not use a lagging replica.
    expect(pools.at(-1)).toBe('write')
  })

  it('checks for an active request on the primary, so a finished one cannot block a new one', async () => {
    const subject = await createTestUser()
    const finished = await createDataRequest(subject.id, subject.id)
    await markDataRequestFailed(finished.id)

    const { pools, result } = await observeTestPostgresQueryPools(
      '/* getLatestDataRequest */',
      () => createDataRequestOrConflict(subject.id, subject.id),
    )

    expect(result.type).toBe('created')
    expect(pools).toEqual(['write'])
  })

  it('returns null conflict metadata when the follow-up read is no longer active', async () => {
    const subject = await createTestUser()
    const failed = await createDataRequest(subject.id, subject.id)
    await markDataRequestFailed(failed.id)
    const failedLatest = await getLatestDataRequest(subject.id, subject.id)
    expect(failedLatest).toMatchObject({ id: failed.id, status: 'failed' })
    await createDataRequest(subject.id, subject.id)
    onTestFinished(
      answerPostgresReadsForTest('/* getLatestDataRequest */', [[], [{ ...failedLatest }]]),
    )

    const result = await createDataRequestOrConflict(subject.id, subject.id)

    expect(result).toEqual({ type: 'conflict', existing: null })
  })

  it('retries a deadlocked insert and returns the active request conflict', async () => {
    const subject = await createTestUser()
    const existing = await createDataRequest(subject.id, subject.id)
    onTestFinished(answerPostgresReadsForTest('/* getLatestDataRequest */', [[]]))
    onTestFinished(rejectNextPostgresTransactionForTest(new TestPostgresDeadlock()))

    await expect(createDataRequestOrConflict(subject.id, subject.id)).resolves.toEqual({
      type: 'conflict',
      existing,
    })
  })

  it('rethrows non-conflict insert errors', async () => {
    const subject = await createTestUser()

    await expect(createDataRequestOrConflict(subject.id, randomUUID())).rejects.toMatchObject({
      code: '23503',
    })
  })
})
