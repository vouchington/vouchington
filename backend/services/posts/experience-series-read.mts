import { getExperienceSeriesMembership } from './experience-series-membership.mts'
import { read } from '@data-stores/psql'
import { buildDirectPostEligibilityFilter } from '@modules/feed-query-builders'
import { isModerationStaff } from '@services/users'
import type { PrivateUser } from '@services/users/types'
import type { Post } from '@voucha/types/entities/post'
import type { ExperienceSeriesMember } from '@voucha/types/entities/experience'
import sql from 'sql-template-strings'

type SeriesDirection = 'latest' | 'previous' | 'next'
type SeriesRow = {
  anchor_id: string
  direction: SeriesDirection
  id: string | null
  title: string | null
  slug: string | null
  declared_language: string | null
  lingua_rs_detected_language: string | null
}

export async function getExperienceSeriesForMember(currentUser: PrivateUser, postId: string) {
  const visible = buildDirectPostEligibilityFilter('member', 'member', {
    currentUserId: currentUser.id,
    isModerationStaff: isModerationStaff(currentUser),
  })
  const statement = sql`/* getExperienceSeriesForMember */
      SELECT member.experience_series_id
      FROM posts member
      WHERE member.id = ${postId}
        AND member.experience_series_id IS NOT NULL
        AND member.deleted_at IS NULL AND `
  statement.append(visible)
  const {
    rows: [member],
  } = await read<{ experience_series_id: string }>(statement, { readOnly: false })
  return member?.experience_series_id
}

export async function attachExperienceSeriesPreviews<T extends Post | null | undefined>(
  currentUser: PrivateUser | null | undefined,
  posts: T[],
): Promise<T[]> {
  const ids = posts.flatMap(post => (post?.post_type === 'experience' ? [post.id] : []))
  if (!ids.length) return posts
  const membership = await getExperienceSeriesMembership(ids)
  const anchors = ids.filter((_, index) => membership[index]?.inSeries)
  if (!anchors.length) return posts
  const previews = await getExperienceSeriesPreviews(currentUser, anchors)
  return posts.map(post => {
    const preview = post && previews.get(post.id)
    return preview ? { ...post, experience_series_preview: preview } : post
  })
}

export async function getExperienceSeriesPreviews(
  currentUser: PrivateUser | null | undefined,
  visibleAnchorIds: readonly string[],
): Promise<Map<string, ExperienceSeriesMember[]>> {
  const members = await readExperienceSeries(currentUser, visibleAnchorIds, 'preview')
  const previews = new Map<string, ExperienceSeriesMember[]>()
  for (const { anchor_id, direction: _, id, title, ...projection } of members) {
    if (id === null || title === null) continue
    const preview = previews.get(anchor_id)
    const member = { id, title, ...projection }
    if (preview) preview.push(member)
    else previews.set(anchor_id, [member])
  }
  return previews
}

export async function readExperienceSeries(
  currentUser: PrivateUser | null | undefined,
  visibleAnchorIds: readonly string[],
  view: 'preview' | 'detail',
): Promise<SeriesRow[]> {
  if (visibleAnchorIds.length === 0) return []
  // Fixed windows compose the shared viewer eligibility predicates without taking row locks.
  const directions: SeriesDirection[] = view === 'preview' ? ['latest'] : ['previous', 'next']
  const statement = sql`/* readExperienceSeries */ WITH anchors AS (
    SELECT id, experience_series_id FROM posts
    WHERE id = ANY(${visibleAnchorIds}::uuid[]) AND experience_series_id IS NOT NULL
      AND deleted_at IS NULL
  ) SELECT anchor_id, direction, id, title, slug, declared_language, lingua_rs_detected_language
    FROM (`
  for (const [index, direction] of directions.entries()) {
    if (index > 0) statement.append(' UNION ALL ')
    statement.append(buildSeriesWindow(currentUser, direction))
  }
  statement.append(`) windows
    ORDER BY anchor_id ASC NULLS LAST, direction ASC NULLS LAST,
      CASE WHEN direction = 'next' THEN id END ASC NULLS LAST,
      id DESC NULLS LAST`)
  const { rows } = await read<SeriesRow>(statement, { readOnly: false })
  return rows
}

function buildSeriesWindow(
  currentUser: PrivateUser | null | undefined,
  direction: SeriesDirection,
) {
  // Experience posts are roots. Author and community visibility still apply independently to every member.
  const visible = buildDirectPostEligibilityFilter('member', 'member', {
    currentUserId: currentUser?.id ?? null,
    isModerationStaff: isModerationStaff(currentUser ?? null),
  })
  const order = direction === 'next' ? 'ASC NULLS LAST' : 'DESC NULLS FIRST'
  const relative =
    direction === 'latest'
      ? ''
      : direction === 'next'
        ? 'AND member.id > anchors.id'
        : 'AND member.id < anchors.id'
  return sql`
    SELECT anchors.id AS anchor_id, ${direction}::text AS direction, members.id, members.title,
      (SELECT slug FROM post_slugs WHERE post_id = members.id
        ORDER BY id DESC NULLS FIRST LIMIT 1) AS slug,
      members.declared_language, members.lingua_rs_detected_language
    FROM anchors
    LEFT JOIN LATERAL (
      SELECT member.id, member.title, member.declared_language,
        member.lingua_rs_detected_language
      FROM posts member
      WHERE member.experience_series_id = anchors.experience_series_id
        AND member.id >= anchors.experience_series_id
        AND member.deleted_at IS NULL AND member.archived_at IS NULL
  `
    .append(relative)
    .append(' AND ')
    .append(visible).append(`
      ORDER BY member.id ${order}
      LIMIT 5
    ) members ON true
  `)
}
