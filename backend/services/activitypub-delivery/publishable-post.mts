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
  is_public_once_approved: boolean
  is_since_opt_in: boolean
}

/**
 * - `visible`: anyone can read it, signed in or not.
 * - `held`: hidden only because it waits for a site or community moderator, as after an edit. Other
 *   servers keep the approved text, because they refuse to take a post back once it was deleted.
 * - `gone`: deleted, rejected, taken out of its community, made private, or its author is suspended,
 *   whether or not it also waits for review.
 */
export type PublishablePost =
  | {
      state: 'visible'
      authorId: string
      note: Omit<PublishedNote, 'revisedAt'>
      contentSha256: Buffer
      /** False for a post from before the author left and came back: its text is not sent again. */
      isSinceOptIn: boolean
    }
  | { state: 'held' }
  | { state: 'gone' }

/** Images say nothing as plain text. A link around one goes with it. */
const MARKDOWN_IMAGE =
  /!\[(?:[^[\]]|\[[^[\]]{0,200}\]){0,1000}\](?:\((?:[^()]|\([^()]{0,200}\)){0,2048}\)|\[[^[\]]{0,200}\])/g
const EMPTY_LINK = /\[ {0,3}\](?:\((?:[^()]|\([^()]{0,200}\)){0,2048}\)|\[[^[\]]{0,200}\])/g

function buildExcerpt(markdown: string): string {
  const text = markdown.replaceAll(MARKDOWN_IMAGE, ' ').replaceAll(EMPTY_LINK, ' ')
  return generateExcerpt(text.replaceAll(/[ \t]{2,}/g, ' '), EXCERPT_LENGTH)
}

/** Reads the post on the primary: a stale answer could publish a post that was just hidden. */
export async function getPublishablePost(postId: string): Promise<PublishablePost> {
  const statement = sql`/* getPublishablePost */
    SELECT candidate.id, candidate.created_by_id, candidate.post_type, candidate.title, candidate.markdown,
      candidate.created_at,
      (SELECT post_slugs.slug FROM post_slugs WHERE post_slugs.post_id = candidate.id
        ORDER BY post_slugs.id DESC LIMIT 1) AS slug,
      (SELECT candidate.id >= fn_min_uuidv7(author.fediverse_federation_changed_at) IS TRUE
        FROM users author WHERE author.id = candidate.created_by_id) AS is_since_opt_in, `
  // Archiving closes a post to new activity but keeps its page, so it is not a deletion.
  statement
    .append(
      buildOtherwisePublicPostEligibilityFilter('candidate', 'candidate', {
        includeArchivedCommunities: true,
        includeAwaitingApproval: true,
      }),
    )
    .append(sql` AS is_public_once_approved, `)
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
  if (!post.is_visible) return post.is_public_once_approved ? { state: 'held' } : { state: 'gone' }
  const note = {
    postId: post.id,
    url: getSiteUrl(`/${POST_PATHS[post.post_type]}/${post.slug ?? post.id}`),
    title: post.title,
    excerpt: buildExcerpt(post.markdown),
    publishedAt: post.created_at,
  }
  return {
    state: 'visible',
    authorId: post.created_by_id,
    note,
    isSinceOptIn: post.is_since_opt_in,
    contentSha256: createHash('sha256')
      .update(JSON.stringify([note.title, note.excerpt, note.url]))
      .digest(),
  }
}
