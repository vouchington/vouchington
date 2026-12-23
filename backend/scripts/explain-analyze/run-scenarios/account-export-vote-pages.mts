import { write } from '@data-stores/psql'
import { readEntityVoteExportPage } from '@services/account-data-requests/stream-entity-votes'
import { createTestUser } from '@voucha/test-helpers'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'

const VOTES_PER_TABLE = 2_000
const OLD_BALLOT_ID = '01800000-0000-7000-8000-000000000000'

/** The second page of one heavy voter's entity votes export. */
export async function runAccountExportVotePageScenarios(): Promise<void> {
  const voter = await createTestUser()
  await seedOtherTopicVotes()
  await seedVotes(voter.id)
  // Resumed from a cursor older than every seeded ballot, with this voter's ballots newest: an arm
  // that walked its table's id index would read every other user's ballots before finding one.
  const after = { sort_id: OLD_BALLOT_ID, entity_type: 'post', entity_id: OLD_BALLOT_ID }
  // post_votes has a (user_id, id) index, so it reads about one page. topic_votes has none, so it
  // reads the voter's own ballots and nobody else's. The other fenced tables hold too few seeded
  // rows to tell those apart.
  registerScenarioContract('account-export-entity-votes-page-resumed', {
    expectations: [
      { kind: 'maxProcessedRows', relation: 'post_votes', max: 600 },
      { kind: 'maxProcessedRows', relation: 'topic_votes', max: VOTES_PER_TABLE + 100 },
    ],
    seededRows: { agent_moderation_votes: 14 },
  })
  await runAndCapture('account-export-entity-votes-page-resumed', async () => {
    const rows = await readEntityVoteExportPage(voter.id, after, 500)
    if (rows.length !== 500) throw new Error('Expected a full page after the cursor')
  })
}

/** Older ballots by other users, so the voter's are a small and last-written part of the table. */
async function seedOtherTopicVotes(): Promise<void> {
  await write(
    `/* seedExplainExportOtherVotes */
    INSERT INTO topic_votes (topic_id, user_id, score)
    SELECT topics.id, voters.id, 1
    FROM (SELECT id FROM users LIMIT 10) voters
    CROSS JOIN (SELECT id FROM topics LIMIT $1) topics`,
    [VOTES_PER_TABLE],
  )
}

/** One ballot by `voterId` on each of the first seeded targets of every entity vote table. */
async function seedVotes(voterId: string): Promise<void> {
  const ballots = [
    ['post_votes', 'post_id', 'SELECT id AS post_id FROM posts'],
    ['topic_votes', 'topic_id', 'SELECT id AS topic_id FROM topics'],
    ['hostname_votes', 'hostname_id', 'SELECT id AS hostname_id FROM url_hostnames'],
    [
      'rss_feed_item_votes',
      'rss_feed_item_id',
      'SELECT id AS rss_feed_item_id FROM rss_feed_items',
    ],
    [
      'agent_moderation_votes',
      'post_id, agent_moderation_id',
      'SELECT post_id, id AS agent_moderation_id FROM agent_moderations',
    ],
    ['user_vouch_votes', 'target_user_id', 'SELECT id AS target_user_id FROM users'],
  ] as const
  for (const [table, columns, targets] of ballots) {
    await write(
      `/* seedExplainExportVotes */
      INSERT INTO ${table} (${columns}, user_id, score)
      SELECT ${columns}, $1::uuid, 1 FROM (${targets} LIMIT $2) targets`,
      [voterId, VOTES_PER_TABLE],
    )
    await write(`/* analyzeExplainExportVotes */ ANALYZE ${table}`)
  }
}
