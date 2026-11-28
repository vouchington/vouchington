import { randomUUID } from 'node:crypto'
import { beginTransaction } from '@data-stores/psql'
import type { QueryExecutor } from '@data-stores/psql/types'
import { seedHostnameIds, seedUser } from '../run-support.mts'
import { contentHash } from './common.mts'

export type RelatedPostUrlFixturePost = { id: string; url_id: string | null }
export type RelatedPostUrlFixture = {
  urlIds: string[]
  directUrls: string[]
  aliasUrls: string[]
  aliasTargets: string[]
  backgroundAliasUrls: string[]
  backgroundRootUrls: string[]
  posts: RelatedPostUrlFixturePost[]
  aliasRelatedPostId: string
}

// Keep canonical aliases at a realistic ~20-25% share of urls while giving the partial index
// thousands of unrelated entries so a full walk of idx_urls__canonical_url_id__id stands out.
const BACKGROUND_CANONICAL_ROOTS = 15_000
const BACKGROUND_CANONICAL_ALIASES = 5_000

async function seedPosts(
  query: QueryExecutor,
  directUrls: string[],
  aliasTargets: string[],
  postsPerUrl: number,
  relatedPosts: number,
): Promise<{ posts: RelatedPostUrlFixturePost[]; aliasRelatedPostId: string }> {
  const hotUrlId = directUrls[0]!
  const aliasRelationTargetId = aliasTargets[0]!
  const extraLinks = Array<string>(postsPerUrl - relatedPosts).fill(hotUrlId)
  const discussionInputs = Array<null>(relatedPosts + 1).fill(null)
  const { rows } = await query<RelatedPostUrlFixturePost>(
    `/* seedRelatedPostUrlCapacityPosts */ INSERT INTO posts (
      created_via, post_type, title, created_by_id, url_id, approved_at,
      bedrock_nova_multimodal_v1_content_sha256, llm_moderation_content_sha256
    ) SELECT 'system',
      (CASE WHEN url_id IS NULL THEN 'discussion' ELSE 'link' END)::post_types,
      'EXPLAIN related post', $2, url_id, CURRENT_TIMESTAMP, $3, $3
    FROM unnest($1::uuid[]) AS input(url_id)
    RETURNING id, url_id`,
    [
      [...directUrls, ...aliasTargets.slice(1), ...extraLinks, ...discussionInputs],
      seedUser.id,
      contentHash('related-post-cap'),
    ],
  )
  const discussionIds = rows.filter(post => post.url_id === null).map(post => post.id)
  const aliasRelatedPostId = discussionIds[relatedPosts]!
  await query(
    `/* seedRelatedPostUrlCapacityRelations */ INSERT INTO relation__post__related__url (
      subject_id, object_id, created_by_id, votes_score_up, votes_count_up
    ) SELECT post_id, $2::uuid, $3::uuid, 1, 1 FROM unnest($1::uuid[]) AS input(post_id)
    UNION ALL
    SELECT $4::uuid, $5::uuid, $3::uuid, 1, 1`,
    [
      discussionIds.slice(0, relatedPosts),
      hotUrlId,
      seedUser.id,
      aliasRelatedPostId,
      aliasRelationTargetId,
    ],
  )
  return { posts: rows, aliasRelatedPostId }
}

export async function seedRelatedPostUrlCapacityFixture(options: {
  urlCount: number
  aliasUrlCount: number
  postsPerUrl: number
  relatedPosts: number
}): Promise<RelatedPostUrlFixture> {
  const { urlCount, aliasUrlCount, postsPerUrl, relatedPosts } = options
  const directUrlCount = urlCount - aliasUrlCount
  const prefix = `related-post-capacity-${randomUUID()}`
  await using query = await beginTransaction()
  const { rows: rootRows } = await query<{ id: string }>(
    `/* seedRelatedPostUrlCapacityRoots */ INSERT INTO urls (url, hostname_id, pathname, search_params)
    SELECT 'https://seed-host-0.example.com/' || $1::text || '/r/' || serial,
      $2::uuid, '/' || $1::text || '/r/' || serial, '{}'::jsonb
    FROM generate_series(1, $3::int) AS input(serial) RETURNING id`,
    [prefix, seedHostnameIds[0], directUrlCount + aliasUrlCount + BACKGROUND_CANONICAL_ROOTS],
  )
  const allRoots = rootRows.map(row => row.id)
  const directUrls = allRoots.slice(0, directUrlCount)
  const aliasTargets = allRoots.slice(directUrlCount, urlCount)
  const backgroundRootUrls = allRoots.slice(urlCount)
  const { rows: aliasRows } = await query<{ id: string }>(
    `/* seedRelatedPostUrlCapacityAliases */ INSERT INTO urls (
      url, hostname_id, pathname, search_params, canonical_url_id
    ) SELECT 'https://seed-host-0.example.com/' || $1::text || '/a/' || ordinal,
      $2::uuid, '/' || $1::text || '/a/' || ordinal, '{}'::jsonb, target_id
    FROM unnest($3::uuid[]) WITH ORDINALITY AS input(target_id, ordinal) RETURNING id`,
    [prefix, seedHostnameIds[0], aliasTargets],
  )
  const aliasUrls = aliasRows.map(row => row.id)
  const { rows: bgAliasRows } = await query<{ id: string }>(
    `/* seedRelatedPostUrlCapacityBackgroundAliases */ INSERT INTO urls (
      url, hostname_id, pathname, search_params, canonical_url_id
    ) SELECT 'https://seed-host-0.example.com/' || $1::text || '/bg/' || serial,
      $2::uuid, '/' || $1::text || '/bg/' || serial, '{}'::jsonb,
      ($3::uuid[])[((serial - 1) % $4::int) + 1]
    FROM generate_series(1, $5::int) AS input(serial) RETURNING id`,
    [
      prefix,
      seedHostnameIds[0],
      backgroundRootUrls,
      BACKGROUND_CANONICAL_ROOTS,
      BACKGROUND_CANONICAL_ALIASES,
    ],
  )
  const backgroundAliasUrls = bgAliasRows.map(row => row.id)
  const { posts, aliasRelatedPostId } = await seedPosts(
    query,
    directUrls,
    aliasTargets,
    postsPerUrl,
    relatedPosts,
  )
  await query.commit()
  return {
    urlIds: [...directUrls, ...aliasUrls],
    directUrls,
    aliasUrls,
    aliasTargets,
    backgroundAliasUrls,
    backgroundRootUrls,
    posts,
    aliasRelatedPostId,
  }
}

export async function deleteRelatedPostUrlCapacityFixture(
  fixture: RelatedPostUrlFixture,
): Promise<void> {
  await using query = await beginTransaction()
  // Deleting the owned posts also cascades to the fixture's related-URL rows.
  await query(
    `/* deleteRelatedPostUrlCapacityPosts */ DELETE FROM posts WHERE id = ANY($1::uuid[])`,
    [fixture.posts.map(post => post.id)],
  )
  await query(
    `/* deleteRelatedPostUrlCapacityAliases */ DELETE FROM urls WHERE id = ANY($1::uuid[])`,
    [[...fixture.aliasUrls, ...fixture.backgroundAliasUrls]],
  )
  await query(
    `/* deleteRelatedPostUrlCapacityRoots */ DELETE FROM urls WHERE id = ANY($1::uuid[])`,
    [[...fixture.directUrls, ...fixture.aliasTargets, ...fixture.backgroundRootUrls]],
  )
  await query.commit()
}
