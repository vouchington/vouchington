import type { Context } from '@jongleberry/api-server'
import {
  attachExperienceSeriesPreviews,
  readExperienceSeries,
} from '@services/posts/experience-series-read'
import type { PrivateUser } from '@services/users/types'
import type { Post } from '@voucha/types/entities/post'
import type { ExperienceSeriesMember } from '@voucha/types/entities/experience'
import { getPrivateExperienceSubject } from '@services/experiences/subjects'
import { setPublicCacheHeaders } from './cache-headers.mts'

export async function postListWithExperienceSeries<T extends Post | null | undefined>(
  ctx: Context,
  currentUser: PrivateUser | null | undefined,
  rawPosts: Promise<T[]>,
  allowPublicCache: boolean,
) {
  const posts = rawPosts.then(rows => attachExperienceSeriesPreviews(currentUser, rows))
  if (!currentUser && allowPublicCache) {
    // A preview embeds other posts whose visibility can change independently of this list.
    if (!(await posts).some(post => post?.experience_series_preview?.length))
      setPublicCacheHeaders(ctx)
  }
  return { posts }
}

export function postDetailExperienceFields(
  currentUser: PrivateUser | null,
  post: Post,
  response: Record<string, unknown>,
  viewer: { canUpdatePost: boolean; isUnpublished: boolean },
) {
  if (post.post_type !== 'experience') {
    return { post: response }
  }
  const experienceSubject = getPrivateExperienceSubject(currentUser, post)
  return {
    post: Promise.resolve(experienceSubject).then(subject =>
      postDetailWithExperienceSeries(currentUser, post, response, {
        ...viewer,
        hasActiveSubject: Boolean(subject),
      }),
    ),
    experience_subject: experienceSubject,
  }
}

async function postDetailWithExperienceSeries(
  currentUser: PrivateUser | null | undefined,
  post: Post,
  response: Record<string, unknown>,
  {
    canUpdatePost,
    isUnpublished,
    hasActiveSubject,
  }: { canUpdatePost: boolean; isUnpublished: boolean; hasActiveSubject: boolean },
) {
  const rows = await readExperienceSeries(currentUser, [post.id], 'detail')
  const previous: ExperienceSeriesMember[] = []
  const next: ExperienceSeriesMember[] = []
  for (const { anchor_id: _, direction, id, title, ...projection } of rows) {
    if (id === null || title === null || direction === 'latest') continue
    const members = direction === 'previous' ? previous : next
    members.push({ id, title, ...projection })
  }
  return {
    ...response,
    ...(hasActiveSubject &&
      currentUser?.id === post.created_by_id &&
      !post.archived_at && { can_add_experience_follow_up: true }),
    ...(canUpdatePost && rows.length > 0 && { experience_series_anonymity_locked: true }),
    // Following and subscribing are refused until the community publishes the post.
    ...(currentUser && !isUnpublished && rows.length > 0 && { can_follow_experience_series: true }),
    experience_series_neighbors: { previous, next },
  }
}
