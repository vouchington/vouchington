import { runCleanupBehindTestWrite } from '@voucha/test-helpers/postgres-client-lock-observer'
import { createTestDataRequestSweepNeighbor } from '@voucha/test-helpers/account-data-request-sweep-neighbor'
import { describe, expect, it, onTestFinished } from 'vitest'
import {
  beginTransaction,
  clearTestExportKey,
  completeTestExport,
  getUserDataRequestStatusAndS3KeyForTest,
  createTestUser,
  makeUserDataRequestRecoverableForTest,
  restoreUser,
  softDeleteUser,
} from '@voucha/test-helpers'
import { runBeforePostgresStatementForTest } from '@voucha/test-helpers/injected-failures'
import { createDataRequest } from './create.mts'
import { claimRecoverableDataRequests } from './recovery.mts'
import { dataRequestConfig } from './work-limits.mts'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { expireDataRequests, markDataRequestProcessing } from './update.mts'
import { markDataRequestReady, markDataRequestFailed } from './complete.mts'

// Keep fixtures below the shared sweep's default five- and thirty-minute cutoffs.
const UNSTARTED_AGE_MINUTES = 3
const STALE_AGE_MINUTES = 10

function useShortRecoveryWindows() {
  onTestFinished(
    overrideDynamicConfigFieldsForTest(dataRequestConfig, {
      dispatch_timeout_minutes: 2,
      processing_timeout_minutes: 5,
    }),
  )
}

describe('account data request recovery', () => {
  it('uses updated dispatch and processing recovery windows in the actual claim predicates', async () => {
    const neighbor = await createTestDataRequestSweepNeighbor('stale', STALE_AGE_MINUTES)
    const user = await createTestUser()
    const request = await createDataRequest(user.id, user.id)
    await makeUserDataRequestRecoverableForTest(request.id, 'unstarted', UNSTARTED_AGE_MINUTES)
    const fixtureIds = [request.id, neighbor.request.id]
    expect((await claimRecoverableDataRequests(fixtureIds)).requests).toEqual([])

    useShortRecoveryWindows()
    const dispatched = await claimRecoverableDataRequests([request.id])
    expect(dispatched.requests.map(row => row.requestId)).toEqual([request.id])
    expect(dispatched.requests[0]!.processingAttemptId).toBe(request.processing_attempt_id)
    await makeUserDataRequestRecoverableForTest(request.id, 'stale', STALE_AGE_MINUTES)
    const processing = await claimRecoverableDataRequests([request.id])
    expect(processing.requests.map(row => row.requestId)).toEqual([request.id])
    expect(processing.requests[0]!.processingAttemptId).not.toBe(request.processing_attempt_id)
    expect(await neighbor.readState()).toEqual(neighbor.state)
  })

  it('reuses the token for an unstarted attempt and rotates stale attempts', async () => {
    useShortRecoveryWindows()
    const neighbor = await createTestDataRequestSweepNeighbor('stale', STALE_AGE_MINUTES)
    const user = await createTestUser()
    const request = await createDataRequest(user.id, user.id)
    await makeUserDataRequestRecoverableForTest(request.id, 'unstarted', UNSTARTED_AGE_MINUTES)
    const unstarted = (await claimRecoverableDataRequests([request.id])).requests
    expect(unstarted).toEqual([
      {
        requestId: request.id,
        userId: user.id,
        processingAttemptId: request.processing_attempt_id,
      },
    ])

    await makeUserDataRequestRecoverableForTest(request.id, 'stale', STALE_AGE_MINUTES)
    const stale = (await claimRecoverableDataRequests([request.id])).requests
    expect(stale.map(row => row.requestId)).toEqual([request.id])
    expect(stale[0]!.processingAttemptId).not.toBe(request.processing_attempt_id)
    expect(await neighbor.readState()).toEqual(neighbor.state)
  })

  it('fences stale completion and failure writes by processing attempt id', async () => {
    const user = await createTestUser()
    const request = await createDataRequest(user.id, user.id)
    const staleAttemptId = request.id
    expect(await markDataRequestProcessing(request.id, staleAttemptId)).toBe(false)
    expect(await markDataRequestProcessing(request.id, request.processing_attempt_id)).toBe(true)
    expect(
      await markDataRequestReady(
        request.id,
        'stale.zip',
        new Date(Date.now() + 60_000),
        staleAttemptId,
      ),
    ).toBe(false)
    expect(await markDataRequestFailed(request.id, staleAttemptId, 'stale failure', true)).toBe(
      false,
    )
  })

  it('leaves a busy expired key for the next sweep', async () => {
    const { request, readState, state } = await createTestDataRequestSweepNeighbor('expired')
    await using holder = await beginTransaction()
    await clearTestExportKey(holder, request.id)
    expect(await expireDataRequests(1, [request.id])).toEqual([])
    await holder.rollback()
    expect(await readState()).toEqual(state)
    expect(await expireDataRequests(1, [request.id])).toEqual([state.s3_key])
  })

  it('stops recovery on a busy deleted-owner page and fails it on the next run', async () => {
    useShortRecoveryWindows()
    const user = await createTestUser()
    const request = await createDataRequest(user.id, user.id)
    await makeUserDataRequestRecoverableForTest(request.id, 'stale', STALE_AGE_MINUTES)
    await softDeleteUser(user.id)
    try {
      await using holder = await beginTransaction()
      await completeTestExport(holder, request.id, `${request.id}.zip`)
      expect(await claimRecoverableDataRequests([request.id], 1)).toEqual({
        requests: [],
        hasMore: false,
      })
      await holder.rollback()
      expect((await getUserDataRequestStatusAndS3KeyForTest(request.id))?.status).toBe('processing')
      await claimRecoverableDataRequests([request.id])
      expect((await getUserDataRequestStatusAndS3KeyForTest(request.id))?.status).toBe('failed')
    } finally {
      await restoreUser(user.id)
    }
  })

  it('preserves an export completed while deleted-owner recovery waits', async () => {
    useShortRecoveryWindows()
    const user = await createTestUser()
    const request = await createDataRequest(user.id, user.id)
    const key = `${request.id}.zip`
    await makeUserDataRequestRecoverableForTest(request.id, 'stale', STALE_AGE_MINUTES)
    await softDeleteUser(user.id)
    try {
      const result = await runCleanupBehindTestWrite(
        'claimRecoverableDataRequests:deletedUsers',
        query => completeTestExport(query, request.id, key),
        () => claimRecoverableDataRequests([request.id]),
      )
      expect(result.requests).toEqual([])
      expect(await getUserDataRequestStatusAndS3KeyForTest(request.id)).toEqual({
        status: 'ready',
        s3_key: key,
      })
    } finally {
      await restoreUser(user.id)
    }
  })

  it('locks a deleted owner before failing the export', async () => {
    useShortRecoveryWindows()
    const user = await createTestUser()
    const request = await createDataRequest(user.id, user.id)
    await makeUserDataRequestRecoverableForTest(request.id, 'unstarted', UNSTARTED_AGE_MINUTES)
    await softDeleteUser(user.id)
    let heldBeforeFail = false
    onTestFinished(
      runBeforePostgresStatementForTest('lockUsersForShare', async () => {
        heldBeforeFail = true
      }),
    )
    try {
      expect((await claimRecoverableDataRequests([request.id])).requests).toEqual([])
      expect(heldBeforeFail).toBe(true)
    } finally {
      await restoreUser(user.id)
    }
  })

  it('does not recover an export after its owner is deleted', async () => {
    useShortRecoveryWindows()
    const neighbor = await createTestDataRequestSweepNeighbor('unstarted', UNSTARTED_AGE_MINUTES)
    const user = await createTestUser()
    const request = await createDataRequest(user.id, user.id)
    await makeUserDataRequestRecoverableForTest(request.id, 'unstarted', UNSTARTED_AGE_MINUTES)
    try {
      await softDeleteUser(user.id)
      const { requests: recovered } = await claimRecoverableDataRequests([request.id])
      expect(recovered).toEqual([])
      expect(await neighbor.readState()).toEqual(neighbor.state)
    } finally {
      await restoreUser(user.id)
    }
  })
})
