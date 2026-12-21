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
  DENSE_START,
  OLDER_START,
} from '../seed-data/referral-feed-pages.mts'

/** Keep dense, sparse and unrelated histories in disjoint ID ranges. */
export async function runReferralFeedPageScenarios(): Promise<void> {
  try {
    await using transaction = await beginTransaction()
    await seedReferralFeedPages(transaction)
    await seedReferralFeedPages(transaction, 'unrelated')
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
      after: referralFeedPageId(DENSE_START - 1),
      matches: [],
      tail: null,
    })
    await captureReferralFeedPage(transaction, {
      id: 'referral-feed-unrelated',
      limit: 25,
      after: referralFeedPageId(1000),
      matches: [],
      tail: null,
      // The last inspected row can trigger one latest-link probe.
      maxProcessedRows: 1024 + 1,
    })

    await seedReferralFeedPages(transaction, 'dense')
    // Every third program is disabled, starting with the newest.
    const denseMatches = Array.from(
      { length: 25 },
      (_, i) => DENSE_START + 1 + i + Math.floor(i / 2),
    )
    await captureReferralFeedPage(transaction, {
      id: 'referral-feed-dense',
      limit: 25,
      after: referralFeedPageId(DENSE_START - 1),
      matches: denseMatches,
      tail: DENSE_START + 37,
      maxProcessedRows: 156,
    })
    // One recent match, then a gap longer than the global scan and two owner walks.
    await captureReferralFeedPage(transaction, {
      id: 'referral-feed-mixed',
      limit: 25,
      after: referralFeedPageId(999),
      matches: [1000, ...denseMatches.slice(0, 24)],
      tail: DENSE_START + 35,
      maxProcessedRows: 1024 + 2 * 156 + 4,
    })
  } finally {
    await analyzeReferralFeedPages()
  }

  try {
    await using transaction = await beginTransaction()
    // Seek into the same disabled run, then repeat with a full page and lookahead below it.
    await seedReferralFeedPages(transaction, 'rejected')
    for (const outcome of ['empty', 'matches'] as const) {
      if (outcome === 'matches') await seedReferralFeedPages(transaction, 'older')
      const matches =
        outcome === 'matches' ? Array.from({ length: 25 }, (_, i) => OLDER_START + i) : []
      for (const rejected of [2000, 10000]) {
        await captureReferralFeedPage(transaction, {
          id: `referral-feed-rejected-${rejected}-${outcome}`,
          limit: 25,
          after: referralFeedPageId(OLDER_START - rejected - 1),
          matches,
          tail: matches.at(-1) ?? null,
          maxProcessedRows: 52,
        })
      }
    }
  } finally {
    await analyzeReferralFeedPages()
  }
  try {
    await using transaction = await beginTransaction()
    await seedReferralFeedPages(transaction, 'viewer')
    await captureReferralFeedPage(transaction, {
      id: 'referral-feed-viewer-muted',
      limit: 25,
      after: referralFeedPageId(OLDER_START - 10000 - 1),
      matches: [],
      tail: null,
      // Viewer mutes still require inspecting each link and probing its latest version.
      maxProcessedRows: 20_156,
    })
  } finally {
    await analyzeReferralFeedPages()
  }
}

async function analyzeReferralFeedPages(): Promise<void> {
  await write(`/* analyzeAfterReferralFeedPages */ ANALYZE user_referral_program_links,
      referral_program_topics, topics, urls, url_hostnames`)
}

type ReferralFeedPageScenario = {
  id: string
  limit: number
  after: string
  matches: readonly number[]
  tail: number | null
  maxProcessedRows?: number
}

async function captureReferralFeedPage(
  transaction: TransactionQuery,
  scenario: ReferralFeedPageScenario,
): Promise<void> {
  registerScenarioContract(scenario.id, {
    ...(scenario.matches.length === 0 ? { allowEmptyResult: true } : {}),
    expectations: [
      { kind: 'custom', name: 'referralFeedOwnerWalk' },
      // Include latest-link probes for up to three sparse matches.
      {
        kind: 'maxProcessedRows',
        relation: 'user_referral_program_links',
        max: scenario.maxProcessedRows ?? 1024 + 10,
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
      if (scenario.matches.length === 0) assert.equal(page.page_info.start_cursor, null)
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
