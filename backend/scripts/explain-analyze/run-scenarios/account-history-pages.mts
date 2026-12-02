import assert from 'node:assert/strict'
import { beginTransaction, write, type TransactionQuery } from '@data-stores/psql'
import { getReferralClickLog } from '@services/attribution/click-log'
import { getMembershipHistory } from '@services/memberships/history'
import { getUserReferralLinks } from '@services/user-referral-program-links/get'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture, seedUser } from '../run-support.mts'
import {
  OWNER_HISTORY,
  seedAccountMembershipHistory,
  seedAccountReferralFixture,
} from './account-history-fixtures.mts'

const LIMIT = 100

type Page = {
  results: readonly { id: string }[]
  page_info: { has_next_page: boolean; end_cursor: string | null }
}

function captureHistoryPages(
  scenario: string,
  name: string,
  expected: readonly string[],
  read: (after?: string) => Promise<Page>,
  transaction: TransactionQuery,
): Promise<void> {
  return runAndCapture(
    scenario,
    async () => {
      const first = await read()
      assert.ok(expected.length > LIMIT && expected.length < LIMIT * 2)
      assert.deepEqual(
        first.results.map(row => row.id),
        expected.slice(0, LIMIT),
      )
      assert.equal(first.page_info.has_next_page, true)
      assert.ok(first.page_info.end_cursor)
      const second = await read(first.page_info.end_cursor)
      assert.deepEqual(
        second.results.map(row => row.id),
        expected.slice(LIMIT),
      )
      assert.equal(second.page_info.has_next_page, false)
    },
    undefined,
    name,
    { exactCapturedNames: [name, name], transaction },
  )
}

export async function runAccountHistoryScenarios(): Promise<void> {
  try {
    await using transaction = await beginTransaction()
    const history = await seedAccountMembershipHistory(transaction)
    await transaction(
      '/* analyzeAccountMembershipHistory */ ANALYZE membership_changes, membership_products',
    )
    registerScenarioContract('account-membership-history-at-cap', {
      seededRows: { membership_changes: history.seededChanges },
      crossPartition: {
        membership_changes: 'The account history page includes changes from all retained months.',
      },
      expectations: [
        { kind: 'queryBinds', token: 'LIMIT' },
        // A bitmap scan can read the owner's history before paging. Allow a few extra rows in tiny leaves.
        { kind: 'maxProcessedRows', relation: 'membership_changes', max: OWNER_HISTORY + 8 },
      ],
    })
    await captureHistoryPages(
      'account-membership-history-at-cap',
      'getMembershipHistory',
      history.ids,
      after => getMembershipHistory(history.ownerId, { limit: LIMIT, after, query: transaction }),
      transaction,
    )
  } finally {
    await write(
      '/* restoreAccountMembershipHistoryStats */ ANALYZE membership_changes, membership_products',
    )
  }

  try {
    await using transaction = await beginTransaction()
    const fixture = await seedAccountReferralFixture(transaction)
    await transaction(
      '/* analyzeAccountReferralFixture */ ANALYZE user_referral_program_links, session_referral_attributions',
    )
    registerScenarioContract('account-referral-links-at-cap', {
      expectations: [
        { kind: 'noSeqScan', relation: 'user_referral_program_links' },
        {
          kind: 'usesIndexes',
          indexes: [
            'idx_user_referral_program_links__user_id__list',
            'idx_user_referral_program_links__user_id__foreign_key',
          ],
          anyOf: true,
        },
        // A smaller corpus can choose a bitmap scan over the owner's 200 rows.
        { kind: 'maxProcessedRows', relation: 'user_referral_program_links', max: 200 },
      ],
    })
    const owner = { ...seedUser, id: fixture.ownerId }
    await captureHistoryPages(
      'account-referral-links-at-cap',
      'getUserReferralLinks',
      fixture.ownerLinkIds,
      after =>
        getUserReferralLinks(owner, fixture.ownerId, { limit: LIMIT, after, query: transaction }),
      transaction,
    )
    registerScenarioContract('account-referral-clicks-at-cap', {
      expectations: [
        { kind: 'noSeqScan', relation: 'session_referral_attributions' },
        { kind: 'maxProcessedRows', relation: 'session_referral_attributions', max: LIMIT + 1 },
      ],
      crossPartition: {
        session_referral_attributions:
          'Account click history spans retained partitions after account creation.',
      },
    })
    await captureHistoryPages(
      'account-referral-clicks-at-cap',
      'getReferralClickLog',
      fixture.ownerClickIds,
      async after => {
        const page = await getReferralClickLog(fixture.ownerId, {
          limit: LIMIT,
          after,
          query: transaction,
        })
        let hasConvertedClick = false
        for (const { id } of page.results) {
          const converted = fixture.convertedClickIds.has(id)
          assert.equal(page.clicks[id]?.user_id, converted ? fixture.referredUserId : null)
          assert.equal(page.clicks[id]?.signed_up_at != null, converted)
          hasConvertedClick ||= converted
        }
        assert.deepEqual(Object.keys(page.users), hasConvertedClick ? [fixture.referredUserId] : [])
        return page
      },
      transaction,
    )
  } finally {
    await write(
      '/* restoreAccountReferralStats */ ANALYZE user_referral_program_links, session_referral_attributions',
    )
  }
}
