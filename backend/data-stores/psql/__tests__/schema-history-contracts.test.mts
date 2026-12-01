import assert from 'node:assert/strict'
import { afterAll, describe, expect, it } from 'vitest'
import { onGracefulShutdown } from '../index.mts'
import {
  getHistoryTablesWithoutMutationGuards,
  getHistoryTablesWithoutRetentionComments,
  getHistoryActorContracts,
  getForeignKeysIntoRetiringHistory,
} from '../../../test-helpers/data-stores/psql/schema-history-contracts.mts'
import { historyTablesWithoutRetentionComments } from '../../../test-helpers/data-stores/psql/schema-history-retention-exceptions.mts'

describe('history storage contracts', () => {
  afterAll(onGracefulShutdown)

  it('guards every current revision and change ledger against mutation', async () => {
    const rows = await getHistoryTablesWithoutMutationGuards()
    expect(rows).toEqual([])
  })

  it('documents a retention window and owner for every history table', async () => {
    assert.deepEqual(
      await getHistoryTablesWithoutRetentionComments(),
      historyTablesWithoutRetentionComments.toSorted(),
      'In COMMENT ON TABLE, add nonempty Retention window: and Retention owner: lines. Remove any resolved exception from schema-history-retention-exceptions.mts.',
    )
  })

  it.each(['logs', 'trails', 'histories', 'ledgers', 'records'])(
    'reports a table identified only by a plural audit %s comment',
    async noun => {
      const tableName = `plural_comment_fixture_${noun}`
      const reported = await getHistoryTablesWithoutRetentionComments([
        { tableName, tableComment: `Append-only audit ${noun} for decisions.` },
      ])
      expect(reported).toContain(tableName)
    },
  )

  it('does not report a candidate whose comment is not an audit comment or has retention lines', async () => {
    const reported = await getHistoryTablesWithoutRetentionComments([
      { tableName: 'plain_comment_fixture', tableComment: 'Stores widgets.' },
      {
        tableName: 'retained_audit_fixture',
        tableComment: 'Append-only audit logs.\nRetention window: 90 days\nRetention owner: trust',
      },
    ])
    expect(reported).not.toContain('plain_comment_fixture')
    expect(reported).not.toContain('retained_audit_fixture')
  })

  it('retains change actors and erases only revision author links', async () => {
    const rows = await getHistoryActorContracts()
    expect(rows.filter(row => row.actor_column === 'changed_by_id')).toHaveLength(10)
    expect(rows.filter(row => row.actor_column === 'revised_by_id')).toHaveLength(4)
    expect(
      rows
        .filter(row => row.actor_column === 'changed_by_id')
        .every(
          row => row.target === 'retained_user_identities' && row.deletion === 'r' && row.ensured,
        ),
    ).toBe(true)
    expect(
      rows
        .filter(row => row.actor_column === 'revised_by_id')
        .every(row => row.target === 'users' && row.deletion === 'n'),
    ).toBe(true)
  })

  it('leaves no incoming foreign keys into the retention-managed history ledgers', async () => {
    expect(await getForeignKeysIntoRetiringHistory()).toEqual([])
  })
})
