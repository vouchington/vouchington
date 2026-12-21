import assert from 'node:assert/strict'
import { beginTransaction, write, type TransactionQuery } from '@data-stores/psql'
import { encodeCursor } from '@modules/pagination'
import { getReferralLinksFeed } from '@services/feeds/referral-links/get'
import { registerScenarioContract } from '../plan-expectations.mts'
import { heavyFollowUser, runAndCapture } from '../run-support.mts'
import {
  seedReferralFeedPages,
  referralFeedPageId,
  REFERRAL_FEED_PAGE_START,
} from '../seed-data/referral-feed-pages.mts'

/** Only three links belong to followed users in the 1,001-row range. */
export async function runReferralFeedPageScenarios(): Promise<void> {
  try {
    await using transaction = await beginTransaction()
    await seedReferralFeedPages(transaction)
    await captureReferralFeedPage(transaction, {
      id: 'referral-feed-first',
      limit: 2,
      after: REFERRAL_FEED_PAGE_START,
      matches: [0, 40],
      tail: 40,
    })
    await captureReferralFeedPage(transaction, {
      id: 'referral-feed-gap',
      limit: 1,
      after: referralFeedPageId(0),
      matches: [40],
      tail: 40,
    })
    await captureReferralFeedPage(transaction, {
      id: 'referral-feed-after',
      limit: 1,
      after: referralFeedPageId(40),
      matches: [1000],
      tail: null,
    })
    await captureReferralFeedPage(transaction, {
      id: 'referral-feed-limit100',
      limit: 100,
      after: REFERRAL_FEED_PAGE_START,
      matches: [0, 40, 1000],
      tail: null,
    })
    await captureReferralFeedPage(transaction, {
      id: 'referral-feed-terminal',
      limit: 1,
      after: referralFeedPageId(1000),
      matches: [],
      tail: null,
    })
  } finally {
    await write(`/* analyzeAfterReferralFeedPages */ ANALYZE user_referral_program_links,
      referral_program_topics, topics, urls, url_hostnames`)
  }
}

type ReferralFeedPageScenario = {
  id: string
  limit: number
  after: string
  matches: readonly number[]
  tail: number | null
}

async function captureReferralFeedPage(
  transaction: TransactionQuery,
  scenario: ReferralFeedPageScenario,
): Promise<void> {
  registerScenarioContract(scenario.id, {
    ...(scenario.matches.length === 0 ? { allowEmptyResult: true } : {}),
    expectations: [
      { kind: 'custom', name: 'referralFeedOwnerWalk' },
      // Three followed links and their latest-link probes, even across the 998 unrelated rows.
      { kind: 'maxProcessedRows', relation: 'user_referral_program_links', max: 10 },
    ],
  })
  await runAndCapture(
    scenario.id,
    async () => {
      const page = await getReferralLinksFeed(heavyFollowUser, 'follow_users', {
        limit: scenario.limit,
        after: encodeCursor({ id: scenario.after }),
        query: transaction,
      })
      assert.deepEqual(
        page.results.map(row => row.id),
        scenario.matches.map(referralFeedPageId),
      )
      assert.equal(page.page_info.has_next_page, scenario.tail !== null)
      assert.equal(
        page.page_info.end_cursor,
        scenario.tail === null ? null : encodeCursor({ id: referralFeedPageId(scenario.tail) }),
      )
    },
    undefined,
    undefined,
    { transaction },
  )
}
