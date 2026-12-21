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

/** Exercise sparse cursor ranges before adding two long followed histories. */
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
    const count = 10_000
    await seedReferralFeedPages(transaction, count)
    // Skip the first of each triple. The 25th eligible link is at offset 37.
    await captureReferralFeedPage(transaction, {
      id: 'referral-feed-dense',
      limit: 25,
      after: referralFeedPageId(-count - 1),
      matches: Array.from({ length: 25 }, (_, i) => -count + 1 + i + Math.floor(i / 2)),
      tail: -count + 37,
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
      // Dense reads inspect 39 links including disabled programs. Sparse reads cross
      // up to 998 unrelated links but only probe the three followed links.
      {
        kind: 'maxProcessedRows',
        relation: 'user_referral_program_links',
        max: scenario.id === 'referral-feed-dense' ? 156 : 1010,
      },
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
