import assert from 'node:assert/strict'
import { beginTransaction } from '@data-stores/psql'
import { drainCopyrightEmailAncestorOwnership } from '@services/copyright-notices/email-ancestor-live-ownership'
import { DEFAULT_DATA_RETENTION_CONFIG } from '@services/data-retention/config'
import sql from 'sql-template-strings'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'
import {
  ancestorEdgeTable,
  seedCopyrightEmailAncestorRetention,
} from '../seed-data/copyright-email-ancestor-retention.mts'

const pageSize = DEFAULT_DATA_RETENTION_CONFIG.batch_size
const retentionSettings = {
  'app.copyright_retention_erasure': 'on',
  'app.copyright_operational_retention': 'on',
}
const directions = [
  {
    direction: 'reply',
    scenario: 'copyright-unlinked-reply-edges-at-cap',
    root: 'replyRoot',
    rootColumn: 'reply_message_intake_receipt_id',
    neighborColumn: 'ancestor_message_intake_receipt_id',
    liveColumn: 'reply_live_intake_id',
  },
  {
    direction: 'ancestor',
    scenario: 'copyright-unlinked-ancestor-edges-at-cap',
    root: 'ancestorRoot',
    rootColumn: 'ancestor_message_intake_receipt_id',
    neighborColumn: 'reply_message_intake_receipt_id',
    liveColumn: 'ancestor_live_intake_id',
  },
] as const

export async function runCopyrightEmailAncestorRetentionScenarios(): Promise<void> {
  const fixture = await seedCopyrightEmailAncestorRetention(pageSize)
  assert.equal(fixture.neighbors.length, pageSize + 1)
  const backgroundEdges =
    fixture.neighbors.length *
    (fixture.backgroundAncestors.length + fixture.backgroundReplies.length)
  const continuationId = fixture.neighbors.at(-1)!
  for (const mode of directions) {
    const rootId = fixture[mode.root]
    registerScenarioContract(mode.scenario, {
      seededRows: {
        [ancestorEdgeTable]: backgroundEdges + fixture.neighbors.length * 2,
        copyright_notice_email_intake_notice_links: fixture.linkCount,
      },
      expectations: [
        { kind: 'maxProcessedRows', relation: ancestorEdgeTable, max: pageSize },
        { kind: 'maxProcessedRows', relation: ancestorEdgeTable, max: 1, captureIndex: 1 },
        {
          kind: 'maxProcessedRows',
          relation: 'copyright_notice_email_intake_notice_links',
          max: pageSize,
        },
      ],
    })
    await runAndCapture(
      mode.scenario,
      async () => {
        await using query = await beginTransaction()
        await query(sql`/* setEmailAncestorRetentionCapacity */
          SELECT set_config('app.copyright_retention_erasure', 'on', true),
            set_config('app.copyright_operational_retention', 'on', true)`)
        await query(sql`/* markEmailAncestorRetentionRoot */
          UPDATE copyright_notice_email_intake_receipts
          SET erased_at = CURRENT_TIMESTAMP WHERE id = ${rootId}`)
        const readNeighbors = async () => {
          const { rows } = await query<{ id: string; live_id: string | null }>(
            sql`/* readEmailAncestorRetentionNeighbors */ SELECT `
              .append(
                `${mode.neighborColumn} AS id, ${mode.liveColumn} AS live_id FROM ${ancestorEdgeTable} WHERE ${mode.rootColumn} = `,
              )
              .append(sql`${rootId}::uuid ORDER BY id`),
          )
          return rows
        }
        const first = await drainCopyrightEmailAncestorOwnership(
          query,
          rootId,
          mode.direction,
          pageSize,
          'case',
        )
        assert.equal(first, pageSize)
        assert.deepEqual(await readNeighbors(), [
          { id: fixture.protectedNeighbor, live_id: null },
          { id: continuationId, live_id: rootId },
        ])
        const last = await drainCopyrightEmailAncestorOwnership(
          query,
          rootId,
          mode.direction,
          pageSize,
          'case',
        )
        assert.equal(last, 1)
        assert.deepEqual(await readNeighbors(), [{ id: fixture.protectedNeighbor, live_id: null }])
        const { rows } = await query<{ count: number }>(sql`
          /* countEmailAncestorRetentionBackground */
          SELECT count(*)::int AS count FROM copyright_notice_email_message_ancestors
          WHERE reply_message_intake_receipt_id = ANY(${fixture.backgroundReplies}::uuid[])
             OR ancestor_message_intake_receipt_id = ANY(${fixture.backgroundAncestors}::uuid[])
        `)
        assert.equal(rows[0]!.count, backgroundEdges)
        await query.rollback()
      },
      undefined,
      ['drainCopyrightEmailAncestorOwnership'],
      {
        localSettings: retentionSettings,
        setupQueryNames: ['markEmailAncestorRetentionRoot'],
        expectedSetupQueryCount: 1,
        exactCapturedNames: [
          'setEmailAncestorRetentionCapacity',
          'markEmailAncestorRetentionRoot',
          'drainCopyrightEmailAncestorOwnership',
          'readEmailAncestorRetentionNeighbors',
          'drainCopyrightEmailAncestorOwnership',
          'readEmailAncestorRetentionNeighbors',
          'countEmailAncestorRetentionBackground',
        ],
      },
    )
  }
}
