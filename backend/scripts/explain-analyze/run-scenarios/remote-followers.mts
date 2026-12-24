import { getRemoteActorsWorkLimit } from '@services/remote-actors/work-limits'
import { read } from '@data-stores/psql'
import { v7 as uuidv7 } from 'uuid'
import {
  REMOTE_FOLLOWER_RECORDED_INDEXES,
  REMOTE_FOLLOWER_SEED_COUNT,
  REMOTE_FOLLOWER_TABLE_TAG,
  REMOTE_FOLLOWER_TARGET_SPREAD_COUNT,
} from '../seed-data/remote-followers.mts'
import { seedUuid } from '../seed-data/common.mts'
import { runAndCapture, seedUser } from '../run-support.mts'
import { listInboxesReachedEarlier, listRemoteFollowerInboxPage } from '../run-services.mts'
import { registerScenarioContract } from '../plan-expectations.mts'

const REMOTE_FOLLOWER_PAGE_LIMIT = getRemoteActorsWorkLimit('follower_inbox_batch_size') + 1
const LATE_CURSOR_INDEX = REMOTE_FOLLOWER_SEED_COUNT - REMOTE_FOLLOWER_PAGE_LIMIT - 1

export async function runRemoteFollowerScenarios(): Promise<void> {
  await assertRemoteFollowerSeed()
  registerScenarioContract('remote-follower-inbox-late-cursor', {
    expectations: [{ kind: 'custom', name: 'remoteFollowers' }],
  })
  await runAndCapture('remote-follower-inbox-late-cursor', async () => {
    const page = await listRemoteFollowerInboxPage(
      seedUser.id,
      seedUuid(LATE_CURSOR_INDEX, REMOTE_FOLLOWER_TABLE_TAG),
      REMOTE_FOLLOWER_PAGE_LIMIT,
    )
    if (page.length !== REMOTE_FOLLOWER_PAGE_LIMIT) {
      throw new Error(
        `Expected ${REMOTE_FOLLOWER_PAGE_LIMIT} remote follower candidates after the late cursor, received ${page.length}`,
      )
    }
    return page
  })
  // These followers have an inbox each and a recorded follow, so every probe reads one
  // actor and one follow, and finds it.
  registerScenarioContract('remote-follower-inboxes-reached-earlier', {
    expectations: [
      {
        kind: 'usesIndexes',
        indexes: ['idx_remote_actors__delivery_inbox__id'],
        maxRows: REMOTE_FOLLOWER_PAGE_LIMIT,
      },
      { kind: 'maxProcessedRows', relation: 'remote_actors', max: REMOTE_FOLLOWER_PAGE_LIMIT },
      {
        kind: 'maxProcessedRows',
        relation: 'relation__remote_actor__follow__user',
        max: REMOTE_FOLLOWER_PAGE_LIMIT,
      },
    ],
  })
  await runAndCapture('remote-follower-inboxes-reached-earlier', async () => {
    const inboxUrls = REMOTE_FOLLOWER_RECORDED_INDEXES.map(
      index => `https://remote-follower-${index}.example/users/actor/inbox`,
    )
    const reached = await listInboxesReachedEarlier(
      seedUser.id,
      inboxUrls,
      seedUuid(LATE_CURSOR_INDEX, REMOTE_FOLLOWER_TABLE_TAG),
      uuidv7(),
    )
    if (reached.size !== inboxUrls.length) {
      throw new Error(
        `Expected ${inboxUrls.length} inboxes reached earlier, received ${reached.size}`,
      )
    }
    return reached
  })
}

async function assertRemoteFollowerSeed(): Promise<void> {
  const { rows } = await read<{
    relation_count: string
    target_count: string
  }>(
    `/* assertRemoteFollowerSeed */
     SELECT
       (SELECT COUNT(*)::text
        FROM relation__remote_actor__follow__user
        WHERE object_id = $1 AND subject_id BETWEEN $2 AND $3) AS relation_count,
       (SELECT COUNT(DISTINCT object_id)::text
        FROM relation__remote_actor__follow__user
        WHERE subject_id BETWEEN $2 AND $3) AS target_count`,
    [
      seedUser.id,
      seedUuid(0, REMOTE_FOLLOWER_TABLE_TAG),
      seedUuid(REMOTE_FOLLOWER_SEED_COUNT - 1, REMOTE_FOLLOWER_TABLE_TAG),
    ],
  )
  if (rows[0]?.relation_count !== String(REMOTE_FOLLOWER_SEED_COUNT)) {
    throw new Error(
      `Expected ${REMOTE_FOLLOWER_SEED_COUNT} remote follower seed rows, received ${rows[0]?.relation_count ?? 'none'}`,
    )
  }
  if (rows[0]?.target_count !== String(REMOTE_FOLLOWER_TARGET_SPREAD_COUNT + 1)) {
    throw new Error(
      `Expected ${REMOTE_FOLLOWER_TARGET_SPREAD_COUNT + 1} remote follower relation targets, received ${rows[0]?.target_count ?? 'none'}`,
    )
  }
}
