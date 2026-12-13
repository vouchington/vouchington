import { randomBytes } from 'node:crypto'
import { read, write, type QueryOptions, type TransactionQuery } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { v7 as uuidv7 } from 'uuid'
import type { ContentProvenance } from '@voucha/types/entities/content-provenance'
import type { PostBroadcast, PostPrivacy, PostType } from '@voucha/types/entities/post'
import type { BasicUser } from '@voucha/types/entities/user'
import { buildPrivacyFilter } from '@modules/feed-query-builders/privacy-filter'
import { setTestPostClearanceStatus } from './post-clearance.mts'

export async function insertTestPost(
  data: {
    id?: string
    title: string
    slug: string
    createdById: string | null
    markdown: string
    postType?: PostType
    urlId?: string
    creationSourceUrlId?: string
    rootId?: string | null
    parentId?: string | null
    communityId?: string | null
    broadcast?: PostBroadcast
    privacy?: PostPrivacy
    isAnonymous?: boolean
    /** The channel and OAuth client that wrote the row; test posts default to `system`. */
    provenance?: ContentProvenance
    clearanceStatus?: 'pending' | 'approved' | 'rejected' | 'in_review'
    createdAt?: Date
    embeddingSha256?: string
  },
  options: { query?: TransactionQuery } = {},
): Promise<string> {
  const embeddingSha256 = data.embeddingSha256 || `\\x${randomBytes(32).toString('hex')}`
  const id = data.id ?? (data.createdAt ? uuidv7({ msecs: data.createdAt.getTime() }) : null)
  const insertPostQuery = sql`/* insertTestPost */
    INSERT INTO posts (
      id,
      post_type, title, markdown, created_by_id,
      root_post_id, parent_post_id, community_id, broadcast, privacy, is_anonymous,
      gemini_embedding_2_content_sha256,
      llm_moderation_content_sha256,
      created_via, created_via_oauth_client_id
  `
  if (data.urlId) insertPostQuery.append(sql`, url_id`)
  if (data.creationSourceUrlId) insertPostQuery.append(sql`, creation_source_url_id`)
  insertPostQuery.append(sql`
    ) VALUES (
      COALESCE(${id}::uuid, uuidv7()),
      ${data.postType || 'discussion'}, ${data.title}, ${data.markdown}, ${data.createdById},
      ${data.rootId === undefined ? null : data.rootId},
      ${data.parentId === undefined ? null : data.parentId},
      ${data.communityId === undefined ? null : data.communityId},
      ${data.broadcast ?? 'everyone'}, ${data.privacy ?? 'public'}, ${data.isAnonymous ?? false},
      ${embeddingSha256}, ${`\\x${'0'.repeat(64)}`}, ${data.provenance?.createdVia ?? 'system'},
      ${data.provenance?.oauthClientId ?? null}
  `)
  if (data.urlId) insertPostQuery.append(sql`, ${data.urlId}`)
  if (data.creationSourceUrlId) insertPostQuery.append(sql`, ${data.creationSourceUrlId}`)
  insertPostQuery.append(') RETURNING id')
  const { rows: postRows } = await write<{ id: string }>(insertPostQuery, options)
  const postId = postRows[0].id
  const clearanceStatus = data.clearanceStatus ?? 'approved'
  if (clearanceStatus !== 'pending') {
    await setTestPostClearanceStatus(
      postId,
      clearanceStatus,
      data.createdById,
      undefined,
      undefined,
      options,
    )
  }
  await write(
    sql`/* insertTestPost:slug */
    INSERT INTO post_slugs (post_id, slug)
    VALUES (${postId}, ${data.slug})
  `,
    options,
  )
  return postId
}

export async function insertTestPostSlugsInOneMillisecond(postId: string): Promise<string> {
  const msecs = Date.now()
  const [olderId, newerId] = [uuidv7({ msecs }), uuidv7({ msecs })].toSorted()
  const olderSlug = `copyright-older-${uuidv7()}`
  const newerSlug = `copyright-newer-${uuidv7()}`
  await write(sql`/* insertTestPostSlugsInOneMillisecond */
    INSERT INTO post_slugs (id, post_id, slug)
    VALUES (${olderId}, ${postId}, ${olderSlug}), (${newerId}, ${postId}, ${newerSlug})`)
  return newerSlug
}
export async function setPostDeclaredLanguage(postId: string, lang: string | null): Promise<void> {
  await write(
    sql`/* setPostDeclaredLanguage */ UPDATE posts SET declared_language = ${lang} WHERE id = ${postId}`,
  )
}

export async function deleteTestPost(postId: string): Promise<void> {
  await write(
    sql`/* deleteTestPost */
    UPDATE posts
    SET deleted_at = NOW()
    WHERE id = ${postId}
  `,
  )
}

export async function deleteTestPostSlugs(postId: string): Promise<void> {
  await write(sql`/* deleteTestPostSlugs */ DELETE FROM post_slugs WHERE post_id = ${postId}`)
}

export async function getTestPostDeletedAt(postId: string): Promise<Date | null> {
  const { rows } = await read<{ deleted_at: Date | null }>(
    sql`/* getTestPostDeletedAt */
    SELECT deleted_at FROM posts WHERE id = ${postId} LIMIT 1
  `,
  )
  return rows[0]?.deleted_at ?? null
}

export async function insertTestPostReview(
  postId: string,
  topicId: string,
  rating = 5,
): Promise<void> {
  await write(
    sql`/* insertTestPostReview */
    INSERT INTO post_review_topic_ratings (post_id, topic_id, rating)
    VALUES (${postId}, ${topicId}, ${rating})
  `,
  )
}
/** Directly set votes_score_up on a post (votes_score_net is generated as votes_score_up - votes_score_down) */
export async function setPostVotesScoreUp(postId: string, scoreUp: number): Promise<void> {
  await write(
    sql`/* setPostVotesScoreUp */
    UPDATE posts
    SET votes_score_up = ${scoreUp}
    WHERE id = ${postId}
  `,
  )
}

export async function updatePostTitleMarkdown(
  postId: string,
  title: string,
  markdown: string,
  options: QueryOptions = {},
): Promise<void> {
  await write(
    sql`/* updatePostTitleMarkdown */
    UPDATE posts
    SET title = ${title},
      markdown = ${markdown}
    WHERE id = ${postId}
  `,
    options,
  )
}

export async function setTestPostContentSha(postIds: string[], sha: Buffer): Promise<void> {
  await write(sql`/* setTestPostContentSha */
    UPDATE posts
    SET llm_moderation_content_sha256 = ${sha}
    WHERE id = ANY(${postIds}::uuid[])
  `)
}

export async function getPostIdsByPrivacyFilter(currentUser?: BasicUser | null): Promise<string[]> {
  const query = sql`/* getPostIdsByPrivacyFilter */ SELECT id FROM posts WHERE`
  // The production privacy predicate is what these tests exercise. A local copy would bypass it.
  const filter = buildPrivacyFilter('posts', currentUser)
  query.append(sql` `).append(filter ?? sql`TRUE`)
  const { rows } = await read<{ id: string }>(query)
  return rows.map((r: { id: string }) => r.id)
}

export {
  updatePostEmbeddingData,
  updatePostUpdatedAt,
  getPostEmbeddingData,
} from './posts-embeddings.mts'

/** Set weighted vote inputs for score-ordering fixtures. */
export async function setTestPostVoteScores(
  postId: string,
  scoreUp: number,
  scoreDown: number,
): Promise<void> {
  await write(sql`/* setTestPostVoteScores */
    UPDATE posts SET votes_score_up = ${scoreUp}, votes_score_down = ${scoreDown}
    WHERE id = ${postId}
  `)
}
