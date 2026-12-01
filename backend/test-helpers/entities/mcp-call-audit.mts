import { randomUUID } from 'node:crypto'
import { read, write } from '@data-stores/psql'
import { createMonthlyPartitions } from '@vouchington/postgres/partitions'
import { v7 as uuidv7 } from 'uuid'

export type TestMcpCallAuditEvent = {
  audience: string
  correlation_id: string
  actor_user_id: string
  oauth_client_id: string | null
  api_key_id: string | null
  resource: string
  jsonrpc_method: string | null
  tool_name: string | null
  outcome: string
  occurred_at: Date
}

// Every audit row written for the actor, oldest first. An OAuth row carries the client's public
// OAuth client_id string (the table stores the internal client row id); an API-key row carries the
// key id instead and a null client.
export async function readTestMcpCallAuditEvents(
  actorUserId: string,
): Promise<TestMcpCallAuditEvent[]> {
  const result = await read<TestMcpCallAuditEvent>(
    `/* readTestMcpCallAuditEvents */ SELECT
       event.audience, event.correlation_id, event.actor_user_id,
       client.client_id AS oauth_client_id, event.api_key_id, event.resource, event.jsonrpc_method,
       event.tool_name, event.outcome, event.occurred_at
     FROM mcp_call_audit_events AS event
     LEFT JOIN oauth_clients AS client ON client.id = event.oauth_client_id
     WHERE event.actor_user_id = $1
     ORDER BY event.id`,
    [actorUserId],
  )
  return result.rows
}

// Narrow option projection for merged-tool tests; existing audit consumers keep their row shape.
export async function readTestMcpCallAuditOptions(actorUserId: string): Promise<
  Array<{
    correlation_id: string
    tool_name: string | null
    tool_option: string | null
    outcome: string
  }>
> {
  const result = await read<{
    correlation_id: string
    tool_name: string | null
    tool_option: string | null
    outcome: string
  }>(
    `/* readTestMcpCallAuditOptions */ SELECT
       correlation_id, tool_name, tool_option, outcome
     FROM mcp_call_audit_events
     WHERE actor_user_id = $1
     ORDER BY id`,
    [actorUserId],
  )
  return result.rows
}

// The whole stored row as text, for asserting that no secret or argument was ever persisted.
export async function readTestMcpCallAuditRowText(actorUserId: string): Promise<string[]> {
  const result = await read<{ row_text: string }>(
    `/* readTestMcpCallAuditRowText */ SELECT event::text AS row_text
     FROM mcp_call_audit_events AS event
     WHERE event.actor_user_id = $1
     ORDER BY event.id`,
    [actorUserId],
  )
  return result.rows.map(row => row.row_text)
}

// Attempts to rewrite every audit row of the actor, for asserting that the log is append-only.
export async function updateTestMcpCallAuditOutcomes(actorUserId: string): Promise<void> {
  await write(
    `/* updateTestMcpCallAuditOutcomes */ UPDATE mcp_call_audit_events
     SET outcome = 'accepted'
     WHERE actor_user_id = $1`,
    [actorUserId],
  )
}

// Attempts to remove every audit row of the actor, for asserting that the log is append-only.
export async function deleteTestMcpCallAuditEvents(actorUserId: string): Promise<void> {
  await write(
    `/* deleteTestMcpCallAuditEvents */ DELETE FROM mcp_call_audit_events
     WHERE actor_user_id = $1`,
    [actorUserId],
  )
}

export async function createTestMcpCallAuditMonth(monthStart: Date): Promise<void> {
  await createMonthlyPartitions(write, {
    tables: [{ table: 'mcp_call_audit_events', pastMonths: 0, futureMonths: 0 }],
    baseDate: monthStart,
  })
}

/** Inserts an audit row with a controlled UUIDv7 timestamp to place it in a reserved test month. */
export async function insertTestMcpCallAuditEventAt({
  actorUserId,
  apiKeyId,
  occurredAt,
}: {
  actorUserId: string
  apiKeyId: string
  occurredAt: Date
}): Promise<string> {
  const id = uuidv7({ msecs: occurredAt.getTime() })
  await write(
    `/* insertTestMcpCallAuditEventAt */
     INSERT INTO mcp_call_audit_events
       (id, audience, correlation_id, actor_user_id, api_key_id, resource, jsonrpc_method, outcome)
     VALUES ($1::uuid, 'user', $2::uuid, $3::uuid, $4::uuid, 'https://example.test/mcp', 'tools/list', 'accepted')`,
    [id, randomUUID(), actorUserId, apiKeyId],
  )
  return id
}

/** Creates two adjacent monthly partitions (Jan and Feb of `year`) with one audit row in each. */
export async function seedTestMcpCallAuditMonths(
  actorUserId: string,
  apiKeyId: string,
  year: number,
) {
  const janStart = new Date(Date.UTC(year, 0, 1))
  const febStart = new Date(Date.UTC(year, 1, 1))
  await Promise.all([createTestMcpCallAuditMonth(janStart), createTestMcpCallAuditMonth(febStart)])
  const [janId, febId] = await Promise.all([
    insertTestMcpCallAuditEventAt({ actorUserId, apiKeyId, occurredAt: janStart }),
    insertTestMcpCallAuditEventAt({ actorUserId, apiKeyId, occurredAt: febStart }),
  ])
  return { janStart, febStart, janId, febId }
}

/** Primary read for asserting committed partition-retirement final state. */
export async function readTestMcpCallAuditEventIds(actorUserId: string): Promise<string[]> {
  const { rows } = await write<{ id: string }>(
    `/* readTestMcpCallAuditEventIds */ SELECT id FROM mcp_call_audit_events
     WHERE actor_user_id = $1 ORDER BY id`,
    [actorUserId],
  )
  return rows.map(row => row.id)
}
