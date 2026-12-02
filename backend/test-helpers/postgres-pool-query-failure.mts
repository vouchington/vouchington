import { read, readPool, writePool } from '@data-stores/psql'
import {
  withPostgresPoolQueryFailureForTest as withPoolsPoolQueryFailureForTest,
  type FaultCommand,
} from 'vouchington-tooling/postgres-test-faults'
import { getOptionalRequestClientInfo } from '../modules/request-client-info/index.mts'
import { getActivityPubInboxTestRequestId } from './api/request-query-profile.mts'

/**
 * The first connection on any pool settles pgvector registration, which then restores every pool's
 * original `connect`. A fault installed before that settles has its `connect` wrapper overwritten,
 * so the lease never reaches the pool core and the target statement runs unfaulted. A file whose
 * first database call is the fault therefore failed whenever no earlier file in its worker had
 * connected. Connect once first so the wrappers installed below are the last writer.
 */
async function settlePoolConnectOverrides(): Promise<void> {
  await read('/* settlePoolConnectOverrides */ SELECT 1')
}

/** Let the unchanged pg.Pool.query core execute its original SQL on an actual aborted Voucha client. */
export async function withPostgresPoolQueryFailureForTest<Result>(
  queryMarker: string,
  operation: () => Promise<Result>,
  options: {
    command?: FaultCommand
    requestId?: string
    matchesValues?: (values: readonly unknown[]) => boolean
  } = {},
): Promise<{ result: Result; error: Error }> {
  await settlePoolConnectOverrides()
  return withPoolsPoolQueryFailureForTest(queryMarker, operation, {
    pools: [readPool, writePool],
    command: options.command,
    matchesValues: options.matchesValues,
    requestId: options.requestId,
    isOwnedRequest: requestId =>
      (getOptionalRequestClientInfo()?.requestId ?? getActivityPubInboxTestRequestId()) ===
      requestId,
  })
}
