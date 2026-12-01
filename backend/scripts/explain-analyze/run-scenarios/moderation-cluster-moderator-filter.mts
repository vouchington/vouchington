import assert from 'node:assert/strict'
import { write } from '@data-stores/psql'
import { selectEntityClusterRows } from '@services/moderation-reports/clustered-query'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'
import { clusterScalePostIds } from '../seed-data/moderation-cluster-pages.mts'
import { seedUuid } from '../seed-data/common.mts'

const OWNER_POST_COUNT = 4
const PAGE_LIMIT = 4

/**
 * The staff moderator filter checks each cluster candidate before the page limit. The reported posts
 * that a moderator wrote sit at the far end of a descending scan, so the capture measures the
 * per-candidate probes across every pending cluster ahead of them. The seed community's owner
 * membership already exists (an owner is a moderator); the fixture only moves a few reported posts into that community.
 */
export async function runModerationClusterModeratorFilterScenarios(): Promise<void> {
  const ownerPostIds = clusterScalePostIds().slice(0, OWNER_POST_COUNT)
  await write(
    `/* seedModerationClusterModeratorFilter */
    UPDATE posts SET community_id = $2::uuid, created_by_id = $3::uuid
    WHERE id = ANY($1::uuid[])`,
    [ownerPostIds, seedUuid(0, '14'), seedUuid(0, '01')],
  )
  await write('/* seedModerationClusterModeratorFilter:analyze */ ANALYZE posts')

  const scenarioId = 'moderation-clusters-pending-about-community-moderator'
  registerScenarioContract(scenarioId, {
    forbidSequentialScans: ['moderation_reports'],
    expectations: [{ kind: 'queryBinds', token: 'LIMIT' }],
  })
  await runAndCapture(
    scenarioId,
    async () => {
      const rows = await selectEntityClusterRows({
        limit: PAGE_LIMIT,
        status: 'pending',
        sortAsc: false,
        aboutCommunityModerator: true,
      })
      assert(rows.length > 0)
      assert(rows.every(row => row.entity_type === 'post'))
    },
    undefined,
    'listClusteredModerationReports:clusters',
  )
}
