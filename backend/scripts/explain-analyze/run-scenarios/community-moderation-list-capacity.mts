import assert from 'node:assert/strict'
import { beginTransaction, write, type TransactionQuery } from '@data-stores/psql'
import { encodeCursor, encodeScopedUuidCursor } from '@modules/pagination'
import { searchApplications } from '@services/communities/applications/get'
import { searchInvites } from '@services/communities/invites/get'
import { searchCommunityRestrictions } from '@services/communities/restrictions/search'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'
import { seedCommunityModerationListCapacity } from './community-moderation-list-capacity-fixture.mts'

const limit = 100

function idCursor(id: string): string {
  return encodeCursor({ name: id, id })
}

export async function runCommunityModerationListCapacityScenarios(): Promise<void> {
  try {
    // Disposal rolls the fixture back, so no cascading delete runs afterwards.
    await using transaction = await beginTransaction()
    const fixture = await seedCommunityModerationListCapacity(transaction)
    const { communityId, pendingApplicationIds, inviteIds, pastRestrictionIds } = fixture
    await transaction(`/* analyzeCommunityModerationListCapacity */
      ANALYZE community_applications, community_application_answers, community_invites, community_restrictions`)
    await runApplicationCapacityScenario(
      transaction,
      communityId,
      pendingApplicationIds,
      fixture.seededApplicationCount,
    )
    await runInviteCapacityScenario(transaction, communityId, inviteIds, fixture.seededInviteCount)
    await runRestrictionCapacityScenario(
      transaction,
      communityId,
      pastRestrictionIds,
      fixture.seededRestrictionCount,
    )
  } finally {
    // The rollback restores the statistics rows but not the in-place relation tuple counts.
    await write(`/* analyzeCommunityModerationListCapacityRestoreStats */
      ANALYZE community_applications, community_application_answers, community_invites, community_restrictions`)
  }
}

async function runApplicationCapacityScenario(
  transaction: TransactionQuery,
  communityId: string,
  pendingIds: readonly string[],
  seededRows: number,
): Promise<void> {
  const scenario = 'search-community-applications-at-cap'
  registerScenarioContract(scenario, {
    expectations: [],
    seededRows: { community_applications: seededRows, community_application_answers: seededRows },
  })
  const expectedIds = pendingIds.slice(1, limit + 1)
  await runAndCapture(
    scenario,
    async () => {
      const page = await searchApplications(communityId, {
        status: 'pending',
        limit,
        after: idCursor(pendingIds[0]!),
        query: transaction,
      })
      assert.equal(page.results.length, limit)
      assert.deepEqual(
        page.results.map(row => row.id),
        expectedIds,
      )
      assert.ok(page.results.every(row => row.status === 'pending' && row.answer_count === 1))
      assert.deepEqual(page.page_info, {
        has_next_page: true,
        start_cursor: idCursor(expectedIds[0]!),
        end_cursor: idCursor(expectedIds.at(-1)!),
      })
    },
    undefined,
    'searchApplications',
    { exactCapturedNames: ['searchApplications'], transaction },
  )
}

async function runInviteCapacityScenario(
  transaction: TransactionQuery,
  communityId: string,
  inviteIds: readonly string[],
  seededRows: number,
): Promise<void> {
  const scenario = 'search-community-invites-at-cap'
  registerScenarioContract(scenario, {
    expectations: [
      {
        kind: 'usesIndexes',
        indexes: ['idx_community_invites__community_id__id_desc'],
        noSort: true,
      },
      { kind: 'maxProcessedRows', relation: 'community_invites', max: limit + 1 },
    ],
    seededRows: { community_invites: seededRows },
  })
  const start = Math.floor(inviteIds.length / 2)
  const expectedIds = inviteIds.slice(start, start + limit)
  await runAndCapture(
    scenario,
    async () => {
      const page = await searchInvites(communityId, {
        limit,
        after: idCursor(inviteIds[start - 1]!),
        query: transaction,
      })
      assert.equal(page.results.length, limit)
      assert.deepEqual(
        page.results.map(row => row.id),
        expectedIds,
      )
      assert.deepEqual(page.page_info, {
        has_next_page: true,
        start_cursor: idCursor(expectedIds[0]!),
        end_cursor: idCursor(expectedIds.at(-1)!),
      })
    },
    undefined,
    'searchInvites',
    { exactCapturedNames: ['searchInvites'], transaction },
  )
}

async function runRestrictionCapacityScenario(
  transaction: TransactionQuery,
  communityId: string,
  pastIds: readonly string[],
  seededRows: number,
): Promise<void> {
  const scenario = 'search-community-restrictions-at-cap'
  registerScenarioContract(scenario, {
    expectations: [
      {
        kind: 'usesIndexes',
        indexes: ['idx_community_restrictions__community__id'],
        noSort: true,
      },
      // The cursor has one active row after it, in addition to the page and its lookahead.
      { kind: 'maxProcessedRows', relation: 'community_restrictions', max: limit + 2 },
    ],
    seededRows: { community_restrictions: seededRows },
  })
  const scope = `community-restrictions:v1:${communityId}:past:id-desc`
  const cursor = (id: string) => encodeScopedUuidCursor(id, scope)
  const expectedIds = pastIds.slice(1, limit + 1)
  await runAndCapture(
    scenario,
    async () => {
      const page = await searchCommunityRestrictions(communityId, {
        status: 'past',
        limit,
        after: cursor(pastIds[0]!),
        query: transaction,
      })
      assert.equal(page.results.length, limit)
      assert.deepEqual(
        page.results.map(row => row.id),
        expectedIds,
      )
      assert.deepEqual(page.page_info, {
        has_next_page: true,
        start_cursor: cursor(expectedIds[0]!),
        end_cursor: cursor(expectedIds.at(-1)!),
      })
    },
    undefined,
    'searchCommunityRestrictions',
    { exactCapturedNames: ['searchCommunityRestrictions'], useWallClock: true, transaction },
  )
}
