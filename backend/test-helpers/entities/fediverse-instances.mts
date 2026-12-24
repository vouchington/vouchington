import { randomUUID } from 'node:crypto'
import { beginTransaction, read, write, type QueryExecutor } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { v7 as uuidv7 } from 'uuid'
import { insertTestTopic } from './topics/core.mts'
import { insertTestUrlHostname } from './url-hostnames/mutations.mts'
import { createTestUserDirect } from './users-direct.mts'

export async function insertTestFediverseInstance(
  hostname: string,
  integrationStatus?: 'allowed' | 'blocked',
): Promise<string> {
  const [user, hostnameId] = await Promise.all([
    createTestUserDirect(),
    insertTestUrlHostname({ hostname }),
  ])
  const suffix = randomUUID()
  const topicId = await insertTestTopic({
    name: `Fediverse Instance ${suffix}`,
    slug: `fediverse-instance-${suffix}`,
    createdById: user.id,
    topicType: 'fediverse_instance',
    hostnameId,
  })
  await insertTestFediverseInstanceExtension({ topicId, software: 'mastodon' })
  if (integrationStatus) {
    await insertTestFediverseInstanceIntegrationChange({ topicId, integrationStatus })
  }
  return topicId
}

export async function insertTestFediverseInstanceExtension(data: {
  topicId: string
  software?: string
  openRegistrations?: boolean
}): Promise<void> {
  await write(sql`/* insertTestFediverseInstanceExtension */
    INSERT INTO fediverse_instance_topics (topic_id, software, is_open_for_registrations)
    VALUES (${data.topicId}, ${data.software ?? null}, ${data.openRegistrations ?? null})
    ON CONFLICT (topic_id) DO NOTHING
  `)
}

/** The whole stored row, with the columns the public read leaves out. */
export async function getTestFediverseInstanceAttributes(
  topicId: string,
): Promise<Record<string, unknown> | null> {
  const { rows } = await read(sql`/* getTestFediverseInstanceAttributes */
    SELECT software, protocol, nodeinfo_software_version, total_users, monthly_active_users,
      is_open_for_registrations, nodeinfo_raw, integration_status
    FROM fediverse_instance_topics
    WHERE topic_id = ${topicId}
  `)
  return rows[0] ?? null
}

export async function getTestFediverseInstanceIntegrationStatus(
  topicId: string,
): Promise<string | null> {
  const { rows } = await read(sql`/* getTestFediverseInstanceIntegrationStatus */
    SELECT integration_status FROM fediverse_instance_topics WHERE topic_id = ${topicId}
  `)
  return (rows[0]?.integration_status as string | undefined) ?? null
}

export async function getTestFediverseInstanceIntegrationChange(topicId: string): Promise<{
  integration_status: string
  changed_by_id: string | null
  reason: string | null
} | null> {
  const { rows } = await read(sql`/* getTestFediverseInstanceIntegrationChange */
    SELECT change_type AS integration_status, changed_by_id, reason
    FROM fediverse_instance_integration_changes
    WHERE topic_id = ${topicId}
    ORDER BY id DESC
    LIMIT 1
  `)
  return (
    (rows[0] as
      | { integration_status: string; changed_by_id: string | null; reason: string | null }
      | undefined) ?? null
  )
}

// Inserts a row directly into fediverse_instance_integration_changes, bypassing the
// service layer, so tests can control the row's UUIDv7 id (and therefore its
// insert-order relative to other rows) to simulate out-of-order transaction commits.
export async function insertTestFediverseInstanceIntegrationChange(
  data: {
    topicId: string
    integrationStatus: string
    changedById?: string | null
    reason?: string | null
    createdAt?: Date
  },
  query: QueryExecutor = write,
): Promise<string> {
  const id = data.createdAt ? uuidv7({ msecs: data.createdAt.getTime() }) : null
  const changedById = data.changedById === undefined ? null : data.changedById
  const reason = data.reason === undefined ? null : data.reason
  const { rows } = await query<{
    id: string
  }>(sql`/* insertTestFediverseInstanceIntegrationChange */
    INSERT INTO fediverse_instance_integration_changes (id, topic_id, change_type, changed_by_id, reason)
    VALUES (
      COALESCE(${id}::uuid, uuidv7()),
      ${data.topicId},
      ${data.integrationStatus},
      ${changedById},
      ${reason}
    )
    RETURNING id
  `)
  return rows[0]!.id
}

/** Blocks a server in an open transaction, as an admin whose change has not committed yet. */
export async function beginTestFediverseInstanceBlock(topicId: string) {
  const transaction = await beginTransaction()
  try {
    await insertTestFediverseInstanceIntegrationChange(
      { topicId, integrationStatus: 'blocked' },
      transaction,
    )
    return transaction
  } catch (err) {
    await transaction[Symbol.asyncDispose]()
    throw err
  }
}
