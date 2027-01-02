import { invalidate } from '@services/entity-cache/invalidate'
import type { PrivateUser } from '@services/users/types'
import {
  beginTransaction,
  withTransactionOptions,
  write,
  type QueryOptions,
  type TransactionQuery,
} from '@data-stores/psql'
import assert from 'http-assert'
import { currentUserCanModifyFediverseInstanceIntegrationStatus } from './authorization.mts'

export type FediverseIntegrationStatus = 'allowed' | 'blocked'

export async function getIntegrationStatusAsAdmin(
  currentUser: PrivateUser,
  topicId: string,
): Promise<FediverseIntegrationStatus> {
  assert(currentUserCanModifyFediverseInstanceIntegrationStatus(currentUser), 403, 'Forbidden')
  // Moderation reads need the primary so a new block or unblock is immediately visible.
  const { rows } = await write<{ integration_status: FediverseIntegrationStatus }>(
    `/* getFediverseIntegrationStatusAsAdmin */
      SELECT fi.integration_status
      FROM fediverse_instance_topics fi
      JOIN topics t ON t.id = fi.topic_id
      WHERE fi.topic_id = $1 AND t.topic_type = 'fediverse_instance' AND t.deleted_at IS NULL
        AND t.merged_into_topic_id IS NULL`,
    [topicId],
  )
  const instance = rows[0]
  assert(instance, 404, 'Fediverse instance not found')
  return instance.integration_status
}

export type SetIntegrationStatusResult = 'updated' | 'noop'

export type SetIntegrationStatusInput = {
  topicId: string
  integrationStatus: FediverseIntegrationStatus
  reason?: string | null
}

function assertReason(reason: string | null | undefined): void {
  assert(reason === undefined || reason === null || reason.length <= 1000, 400, 'reason too long')
}

async function insertChange(
  input: SetIntegrationStatusInput & { changedById: string | null },
  options: QueryOptions = {},
): Promise<void> {
  assertReason(input.reason)
  await write(
    `/* insertFediverseInstanceIntegrationStatusChange */
      INSERT INTO fediverse_instance_integration_changes
        (topic_id, change_type, changed_by_id, reason)
      VALUES ($1, $2, $3, $4)`,
    [input.topicId, input.integrationStatus, input.changedById, input.reason ?? null],
    options,
  )
}

export async function setIntegrationStatusAsAdmin(
  currentUser: PrivateUser,
  input: SetIntegrationStatusInput,
  options: QueryOptions = {},
): Promise<SetIntegrationStatusResult> {
  assert(currentUserCanModifyFediverseInstanceIntegrationStatus(currentUser), 403, 'Forbidden')
  const run = async (query: TransactionQuery): Promise<SetIntegrationStatusResult> => {
    const { rows } = await query(
      `/* setFediverseInstanceIntegrationStatusAsAdmin:latest */
        SELECT change_type AS integration_status
        FROM fediverse_instance_integration_changes
        WHERE topic_id = $1
        ORDER BY id DESC
        LIMIT 1`,
      [input.topicId],
    )
    const latest = rows[0] as { integration_status: FediverseIntegrationStatus } | undefined
    if (latest?.integration_status === input.integrationStatus) return 'noop'
    await insertChange({ ...input, changedById: currentUser.id }, { query })
    return 'updated'
  }
  const result =
    options.query || options.client
      ? await withTransactionOptions(options, run)
      : await setIntegrationStatusInOwnedTransaction(run)
  if (result === 'updated' && !options.query && !options.client)
    await invalidate.topics(input.topicId)
  return result
}

async function setIntegrationStatusInOwnedTransaction(
  run: (query: TransactionQuery) => Promise<SetIntegrationStatusResult>,
): Promise<SetIntegrationStatusResult> {
  await using transaction = await beginTransaction()
  const result = await run(transaction)
  await transaction.commit()
  return result
}
