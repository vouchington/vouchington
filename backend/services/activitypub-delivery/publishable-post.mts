import { createHash } from 'node:crypto'
import { write } from '@data-stores/psql'
import { buildOtherwisePublicPostEligibilityFilter } from '@modules/feed-query-builders'
import { getSiteUrl } from '@modules/utils/site-origin'
import { generateExcerpt } from '@vouchington/utils/format'
import sql from 'sql-template-strings'
import type { PublishedNote } from './types.mts'

const EXCERPT_LENGTH = 300

/** Member-written posts with a page of their own, and the path of that page. */
const POST_PATHS: Readonly<Record<string, string>> = {
  discussion: 'discussion',
  experience: 'experience',
  link: 'link',
  review: 'review',
}
export const PUBLISHABLE_POST_TYPES = Object.keys(POST_PATHS)

type PostRow = {
  id: string
  created_by_id: string
  slug: string | null
  post_type: string
  title: string
  markdown: string
  created_at: Date
  is_visible: boolean
  is_under_review: boolean
}

/**
 * - `visible`: anyone can read it, signed in or not.
 * - `held`: public but waiting for review, as after an edit. Other servers keep the approved text,
 *   because they refuse to take a post back once it was deleted.
 * - `gone`: deleted, rejected, made private, or its author is suspended.
 */
export type PublishablePost =
  | {
      state: 'visible'
      authorId: string
      note: Omit<PublishedNote, 'revisedAt'>
      contentSha256: Buffer
    }
  | { state: 'held' }
  | { state: 'gone' }

/** Reads the post on the primary: a stale answer could publish a post that was just hidden. */
export async function getPublishablePost(postId: string): Promise<PublishablePost> {
  const statement = sql`/* getPublishablePost */
    SELECT candidate.id, candidate.created_by_id, candidate.post_type, candidate.title, candidate.markdown,
      candidate.created_at,
      (SELECT post_slugs.slug FROM post_slugs WHERE post_slugs.post_id = candidate.id
        ORDER BY post_slugs.id DESC LIMIT 1) AS slug,
      (candidate.privacy = 'public' AND candidate.broadcast = 'everyone'
        AND candidate.approved_at IS NULL AND candidate.rejected_at IS NULL) AS is_under_review, `
  // Archiving closes a post to new activity but keeps its page, so it is not a deletion.
  statement.append(
    buildOtherwisePublicPostEligibilityFilter('candidate', 'candidate', {
      includeArchivedCommunities: true,
    }),
  ).append(sql` AS is_visible
    FROM posts candidate
    WHERE candidate.id = ${postId}
      AND candidate.deleted_at IS NULL
      AND candidate.created_by_id IS NOT NULL
      AND NOT candidate.is_anonymous
      AND candidate.post_type = ANY(${PUBLISHABLE_POST_TYPES}::post_types[])`)
  const { rows } = await write<PostRow>(statement)
  const post = rows[0]
  if (!post) return { state: 'gone' }
  if (!post.is_visible) return post.is_under_review ? { state: 'held' } : { state: 'gone' }
  const note = {
    postId: post.id,
    url: getSiteUrl(`/${POST_PATHS[post.post_type]}/${post.slug ?? post.id}`),
    title: post.title,
    excerpt: generateExcerpt(post.markdown, EXCERPT_LENGTH),
    publishedAt: post.created_at,
  }
  return {
    state: 'visible',
    authorId: post.created_by_id,
    note,
    contentSha256: createHash('sha256')
      .update(JSON.stringify([note.title, note.excerpt, note.url]))
      .digest(),
  }
}
