/**
 * Test helpers for crawl dispatch tiering tests
 */

import { write } from '@data-stores/psql'
import { ValkeyCache } from '@data-stores/valkey/cache'
import sql from 'sql-template-strings'
import { backgroundCpu } from '../../queues/background-cpu/queues.mts'

const robotsTxtCache = new ValkeyCache({
  adminClearExclusion: 'Test probe only',
  prefix: 'urls-domains-robots',
  ttlSeconds: 86_400,
})

export async function setTestRobotsTxtCache(hostname: string, robotsTxt: string): Promise<void> {
  await robotsTxtCache.set(hostname, robotsTxt)
}

export async function deleteTestRobotsTxtCache(...hostnames: string[]): Promise<void> {
  await robotsTxtCache.delete(...hostnames)
}

export async function removeTestCrawlUrlJobs(urlIds: readonly string[]): Promise<void> {
  const owned = new Set(urlIds)
  if (owned.size === 0) return
  const jobs = await backgroundCpu.searchJobs({
    name: 'crawl.crawl_url',
    limit: owned.size + 1_000,
  })
  const matched = jobs.filter(job => {
    const urlId = (job.data as { url_id?: unknown }).url_id
    return typeof urlId === 'string' && owned.has(urlId)
  })
  const chunkSize = 50
  for (let offset = 0; offset < matched.length; offset += chunkSize) {
    await Promise.all(matched.slice(offset, offset + chunkSize).map(job => job.remove()))
  }
}

/**
 * Create a relation__post__related__url row for testing tiered dispatch logic.
 */
export async function createEntityRelationWithElection(
  subjectId: string,
  objectUrlId: string,
  createdById: string,
  votesScoreUp: number,
): Promise<string> {
  const {
    rows: [relation],
  } = await write<{ id: string }>(
    sql`/* createEntityRelationWithElection:insert */
    INSERT INTO "relation__post__related__url" (subject_id, object_id, created_by_id)
    VALUES (${subjectId}, ${objectUrlId}, ${createdById})
    RETURNING id
  `,
  )
  if (votesScoreUp > 0) {
    await write(
      sql`/* createEntityRelationWithElection:score */
      UPDATE "relation__post__related__url"
      SET votes_score_up = ${votesScoreUp}
      WHERE id = ${relation.id}
    `,
    )
  }
  return relation.id
}

export async function setTestPostRelatedUrlRelationScore(
  postId: string,
  urlId: string,
  score: number,
): Promise<void> {
  await write(sql`/* setTestPostRelatedUrlRelationScore */
    UPDATE relation__post__related__url
    SET votes_score_up = ${Math.max(score, 0)},
      votes_score_down = ${Math.max(-score, 0)}
    WHERE subject_id = ${postId} AND object_id = ${urlId}`)
}

/**
 * Create a user_profile_link row for testing tiered dispatch logic.
 */
export async function createTestUserProfileLink(userId: string, urlId: string): Promise<void> {
  await write(
    sql`/* createTestUserProfileLink */
    INSERT INTO user_profile_links (user_id, link_type, url_id)
    VALUES (${userId}, 'url', ${urlId})
  `,
  )
}

export async function deleteTestUserProfileLinksByUrlIds(urlIds: readonly string[]): Promise<void> {
  if (urlIds.length === 0) return
  await write(
    sql`/* deleteTestUserProfileLinksByUrlIds */
    DELETE FROM user_profile_links WHERE url_id = ANY(${urlIds}::uuid[])
  `,
  )
}

export async function deleteTestPostRelatedUrlsByPostIds(
  postIds: readonly string[],
): Promise<void> {
  if (postIds.length === 0) return
  await write(
    sql`/* deleteTestPostRelatedUrlsByPostIds */
    DELETE FROM relation__post__related__url WHERE subject_id = ANY(${postIds}::uuid[])
  `,
  )
}
