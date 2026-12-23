import assert from 'node:assert/strict'
import { encodeCursor, encodeScopedUuidCursor } from '@modules/pagination'
import { searchCopyrightNoticeAssociationTargets } from '@services/copyright-notices/association-search'
import { listCopyrightGuestCapabilityPage } from '@services/copyright-notices/guest-capability-page'
import {
  copyrightNoticesAdditionalMaxValues,
  copyrightSweepConfig,
} from '@services/copyright-notices/work-limits'
import { searchPostsForAdminReview } from '@services/post-clearance/search-review-queue'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture, seedUser } from '../run-support.mts'
import {
  ADMIN_REVIEW_FIXTURE_IDS,
  ASSOCIATION_FIXTURE_IDS,
  ASSOCIATION_MATCH_IDS,
  ASSOCIATION_QUERY,
  ASSOCIATION_SEEDED_NOTICE_COUNT,
  ASSOCIATION_TERMINAL_CURSOR_ID,
  ASSOCIATION_TERMINAL_NOTICE_ID,
  GUEST_CAPABILITY_FIXTURE_IDS,
  GUEST_CAPABILITY_SEEDED_ROWS,
  seedAdminReviewAndGuestReadFixtures,
} from '../seed-data/admin-review-and-guest-reads.mts'
import { seedUuid } from '../seed-data/common.mts'

const PAGE_LIMIT = 100
const moderator = { ...seedUser, roles: ['moderator'] as const }

export async function runAdminReviewAndGuestReadScenarios(): Promise<void> {
  await seedAdminReviewAndGuestReadFixtures(seedUser.id)
  await runAdminReviewQueuePages()
  await runAssociationSearchAtHardCap()
  await runGuestCapabilityPages()
}

async function runAdminReviewQueuePages(): Promise<void> {
  const scenario = 'search-posts-for-admin-review-at-cap'
  const queryName = 'searchPostsForAdminReview'
  registerScenarioContract(scenario, {
    // Each returned post is visited by the queue scan and the clearance projection.
    expectations: [{ kind: 'maxProcessedRows', relation: 'posts', max: 2 * (PAGE_LIMIT + 1) }],
  })
  await runAndCapture(
    scenario,
    async () => {
      let after: string | undefined
      for (const offset of [0, PAGE_LIMIT]) {
        const page = await searchPostsForAdminReview(seedUser, { limit: PAGE_LIMIT, after })
        const ids = ADMIN_REVIEW_FIXTURE_IDS.slice(offset, offset + PAGE_LIMIT)
        assert.deepEqual(
          page.results.map(row => row.id),
          ids,
        )
        assert.equal(page.page_info.has_next_page, true)
        after = encodeCursor({ id: ids.at(-1)! })
        assert.equal(page.page_info.end_cursor, after)
      }

      // The oldest reviewable posts come from the platform-removal seed.
      const last = await searchPostsForAdminReview(seedUser, {
        limit: PAGE_LIMIT,
        after: encodeCursor({ id: seedUuid(PAGE_LIMIT, '18') }),
      })
      assert.deepEqual(
        last.results.map(row => row.id),
        Array.from({ length: PAGE_LIMIT }, (_, index) => seedUuid(PAGE_LIMIT - index - 1, '18')),
      )
      assert.equal(last.page_info.has_next_page, false)
      assert.equal(last.page_info.end_cursor, null)
    },
    undefined,
    queryName,
    { exactCapturedNames: [queryName, queryName, queryName] },
  )
}

async function runAssociationSearchAtHardCap(): Promise<void> {
  const scenario = 'search-copyright-association-at-hard-cap'
  const queryName = 'searchCopyrightNoticeAssociationTargets'
  const candidateLimit = copyrightNoticesAdditionalMaxValues.association_search_candidate_rows
  const matchingIds = new Set(ASSOCIATION_MATCH_IDS)
  const scope = `copyright-notice-association:${ASSOCIATION_QUERY}`
  registerScenarioContract(scenario, {
    expectations: [
      { kind: 'maxProcessedRows', relation: 'copyright_notices', max: candidateLimit + 1 },
    ],
    seededRows: { copyright_notices: ASSOCIATION_SEEDED_NOTICE_COUNT },
  })
  // Exercise the supported hard maximum (the live default is 100).
  const restore = overrideDynamicConfigFieldsForTest(copyrightSweepConfig, {
    association_search_candidate_rows: candidateLimit,
  })
  try {
    await runAndCapture(
      scenario,
      async () => {
        let after: string | undefined
        for (const offset of [0, candidateLimit]) {
          const page = await searchCopyrightNoticeAssociationTargets(
            moderator,
            ASSOCIATION_QUERY,
            after,
          )
          const candidates = ASSOCIATION_FIXTURE_IDS.slice(offset, offset + candidateLimit)
          assert.deepEqual(
            page.copyright_notices.map(notice => notice.id),
            candidates.filter(id => matchingIds.has(id)),
          )
          assert.equal(page.page_info.has_next_page, true)
          // The final inspected notice in each window does not match the query.
          after = encodeScopedUuidCursor(candidates.at(-1)!, scope)
          assert.equal(page.page_info.end_cursor, after)
        }

        const last = await searchCopyrightNoticeAssociationTargets(
          moderator,
          ASSOCIATION_QUERY,
          encodeScopedUuidCursor(ASSOCIATION_TERMINAL_CURSOR_ID, scope),
        )
        assert.deepEqual(
          last.copyright_notices.map(notice => notice.id),
          [ASSOCIATION_TERMINAL_NOTICE_ID],
        )
        assert.equal(last.page_info.has_next_page, false)
        assert.equal(last.page_info.end_cursor, null)
      },
      undefined,
      queryName,
      { exactCapturedNames: [queryName, queryName, queryName] },
    )
  } finally {
    restore()
  }
}

async function runGuestCapabilityPages(): Promise<void> {
  const scenario = 'list-copyright-guest-capabilities-at-cap'
  const queryName = 'listCopyrightGuestCapabilities'
  const capabilityTable = 'copyright_notice_guest_capabilities'
  const noticeId = ASSOCIATION_FIXTURE_IDS[0]!
  const scope = `copyright-guest-capabilities:${noticeId}`
  registerScenarioContract(scenario, {
    expectations: [
      {
        kind: 'maxProcessedRows',
        relation: capabilityTable,
        max: PAGE_LIMIT + 1,
        captureIndex: 0,
      },
      { kind: 'maxProcessedRows', relation: capabilityTable, max: 1, captureIndex: 1 },
      { kind: 'maxBitmapIndexRows', max: 1, captureIndex: 1 },
      {
        kind: 'usesIndexes',
        indexes: ['idx_copyright_notice_guest_capabilities__notice'],
        queryContains: 'AND capability.id <',
      },
    ],
    seededRows: { [capabilityTable]: GUEST_CAPABILITY_SEEDED_ROWS },
  })
  await runAndCapture(
    scenario,
    async () => {
      const first = await listCopyrightGuestCapabilityPage(moderator, noticeId, {
        limit: PAGE_LIMIT,
      })
      const firstIds = GUEST_CAPABILITY_FIXTURE_IDS.slice(0, PAGE_LIMIT)
      const firstCapabilities = first.copyright_guest_capabilities
      const firstReturnedIds = firstCapabilities.map(row => row.id)
      assert.deepEqual(firstReturnedIds, firstIds)
      assert.ok(firstCapabilities.some(row => row.revoked_at !== null))
      assert.ok(firstCapabilities.some(row => row.revoked_at === null))
      const after = encodeScopedUuidCursor(firstIds.at(-1)!, scope)
      assert.deepEqual(first.page_info, {
        has_next_page: true,
        start_cursor: encodeScopedUuidCursor(firstIds[0]!, scope),
        end_cursor: after,
      })

      const last = await listCopyrightGuestCapabilityPage(moderator, noticeId, {
        limit: PAGE_LIMIT,
        after,
      })
      const lastIds = GUEST_CAPABILITY_FIXTURE_IDS.slice(PAGE_LIMIT)
      const lastCapabilities = last.copyright_guest_capabilities
      const lastReturnedIds = lastCapabilities.map(row => row.id)
      assert.deepEqual(lastReturnedIds, lastIds)
      assert.equal(lastCapabilities[0]?.expires_at, '2020-01-30T00:00:00.000Z')
      assert.deepEqual(last.page_info, {
        has_next_page: false,
        start_cursor: encodeScopedUuidCursor(lastIds[0]!, scope),
        end_cursor: null,
      })
    },
    undefined,
    queryName,
    { exactCapturedNames: [queryName, queryName] },
  )
}
