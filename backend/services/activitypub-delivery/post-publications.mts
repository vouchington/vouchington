import { write } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { isMemberFederated } from './eligibility.mts'
import { getPublishablePost, PUBLISHABLE_POST_TYPES } from './publishable-post.mts'

export type PostPublication = {
  post_id: string
  user_id: string
  activity_id: string
  content_sha256: Buffer
  revised_at: Date | null
  withdrawn_at: Date | null
  distributed_at: Date | null
}
export type PostActivityType = 'Create' | 'Update' | 'Delete'

const MAX_SYNC_ATTEMPTS = 3
const STALLED_AFTER_MINUTES = 15

export function getPostActivityType(publication: PostPublication): PostActivityType {
  if (publication.withdrawn_at) return 'Delete'
  return publication.revised_at ? 'Update' : 'Create'
}

/**
 * Of the posts a change touched, those other servers may need to hear about: published ones, and
 * posts written since their author opted in. Everything else stops here, before any job.
 */
export async function listPostsToSync(postIds: readonly string[]): Promise<string[]> {
  if (postIds.length === 0) return []
  const { rows } = await write<{ id: string }>(sql`/* listPostsToSync */
    SELECT post.id
    FROM UNNEST(${[...new Set(postIds)]}::uuid[]) AS input(post_id)
    JOIN posts post ON post.id = input.post_id
    LEFT JOIN activitypub_post_publications publication ON publication.post_id = post.id
    JOIN users author ON author.id = COALESCE(publication.user_id, post.created_by_id)
    WHERE author.is_fediverse_federation_enabled
      AND author.deleted_at IS NULL
      AND publication.withdrawn_at IS NULL
      AND (publication.post_id IS NOT NULL OR (
        post.id >= fn_min_uuidv7(author.fediverse_federation_changed_at)
        AND NOT post.is_anonymous
        AND post.post_type = ANY(${PUBLISHABLE_POST_TYPES}::post_types[])
      ))
    ORDER BY post.id
  `)
  return rows.map(row => row.id)
}

export async function getPostPublication(postId: string): Promise<PostPublication | null> {
  const { rows } = await write<PostPublication>(sql`/* getPostPublication */
    SELECT post_id, user_id, activity_id, content_sha256, revised_at, withdrawn_at, distributed_at
    FROM activitypub_post_publications
    WHERE post_id = ${postId}
  `)
  return rows[0] ?? null
}

/**
 * Compares the post with what other servers were last told and records the next activity, if any.
 * Every write names the activity it replaces, so of two concurrent runs one starts over on the
 * newer row.
 */
export async function syncPostPublication(postId: string): Promise<PostPublication | null> {
  for (let attempt = 0; attempt < MAX_SYNC_ATTEMPTS; attempt++) {
    // oxlint-disable-next-line no-await-in-loop -- each attempt re-reads what a concurrent run wrote.
    const outcome = await trySyncPostPublication(postId)
    if (outcome !== 'conflict') return outcome
  }
  throw new Error('ActivityPub publication kept changing while it was synced')
}

async function trySyncPostPublication(
  postId: string,
): Promise<PostPublication | null | 'conflict'> {
  const publication = await getPostPublication(postId)
  if (publication?.withdrawn_at) return null
  // While the author is out no new activity is recorded: a return compares the post again. A deletion
  // recorded before they left is still delivered.
  const isWanted = publication
    ? await isMemberFederated(publication.user_id)
    : (await listPostsToSync([postId])).length > 0
  if (!isWanted) return null
  // Read after the publication: a post hidden before this point is never recorded as visible.
  const post = await getPublishablePost(postId)

  if (!publication) {
    return post.state === 'visible'
      ? insertPostPublication(postId, post.authorId, post.contentSha256)
      : null
  }
  if (post.state === 'held') return null
  if (post.state === 'gone') return replaceActivity(publication, { withdrawn: true })
  if (!post.isSinceOptIn) return null
  if (post.contentSha256.equals(publication.content_sha256)) return null
  // Servers not reached yet still need the Create, which carries the current text. The end of that
  // distribution syncs again and sends the Update.
  if (!publication.revised_at && !publication.distributed_at) return null
  return replaceActivity(publication, { contentSha256: post.contentSha256 })
}

async function insertPostPublication(
  postId: string,
  authorId: string,
  contentSha256: Buffer,
): Promise<PostPublication | 'conflict'> {
  const { rows } = await write<PostPublication>(sql`/* insertPostPublication */
    INSERT INTO activitypub_post_publications (post_id, user_id, activity_id, content_sha256)
    VALUES (${postId}, ${authorId}, uuidv7(), ${contentSha256})
    ON CONFLICT (post_id) DO NOTHING
    RETURNING post_id, user_id, activity_id, content_sha256, revised_at, withdrawn_at,
      distributed_at
  `)
  return rows[0] ?? 'conflict'
}

async function replaceActivity(
  publication: PostPublication,
  change: { withdrawn: true } | { contentSha256: Buffer },
): Promise<PostPublication | 'conflict'> {
  const contentSha256 =
    'contentSha256' in change ? change.contentSha256 : publication.content_sha256
  const { rows } = await write<PostPublication>(sql`/* replacePostPublicationActivity */
    UPDATE activitypub_post_publications
    SET activity_id = uuidv7(),
      content_sha256 = ${contentSha256},
      revised_at = CASE WHEN ${'withdrawn' in change} THEN revised_at ELSE clock_timestamp() END,
      withdrawn_at = CASE WHEN ${'withdrawn' in change} THEN clock_timestamp() END,
      distributed_at = NULL
    WHERE post_id = ${publication.post_id}
      AND activity_id = ${publication.activity_id}
      AND withdrawn_at IS NULL
    RETURNING post_id, user_id, activity_id, content_sha256, revised_at, withdrawn_at,
      distributed_at
  `)
  return rows[0] ?? 'conflict'
}

export async function markPostPublicationDistributed(
  postId: string,
  activityId: string,
): Promise<void> {
  await write(sql`/* markPostPublicationDistributed */
    UPDATE activitypub_post_publications SET distributed_at = clock_timestamp()
    WHERE post_id = ${postId} AND activity_id = ${activityId} AND distributed_at IS NULL
  `)
}

/** Posts of a member that other servers may still hold, in post order. */
export async function listPublishedPostPage(
  userId: string,
  afterPostId: string | null,
  limit: number,
): Promise<string[]> {
  const statement = sql`/* listPublishedPostPage */
    SELECT post_id
    FROM activitypub_post_publications
    WHERE user_id = ${userId} AND withdrawn_at IS NULL`
  if (afterPostId) statement.append(sql` AND post_id > ${afterPostId}`)
  statement.append(sql` ORDER BY post_id LIMIT ${limit}`)
  const { rows } = await write<{ post_id: string }>(statement)
  return rows.map(row => row.post_id)
}

/** Publications whose distribution should have finished by now, in post order. */
export async function listStalledPostPublications(
  afterPostId: string | null,
  limit: number,
): Promise<Array<Pick<PostPublication, 'post_id' | 'activity_id'>>> {
  const statement = sql`/* listStalledPostPublications */
    SELECT post_id, activity_id
    FROM activitypub_post_publications
    WHERE distributed_at IS NULL
      AND updated_at < CURRENT_TIMESTAMP - ${STALLED_AFTER_MINUTES} * INTERVAL '1 minute'`
  if (afterPostId) statement.append(sql` AND post_id > ${afterPostId}`)
  statement.append(sql` ORDER BY post_id LIMIT ${limit}`)
  const { rows } = await write<Pick<PostPublication, 'post_id' | 'activity_id'>>(statement)
  return rows
}
