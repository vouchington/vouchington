import type { Context } from '@jongleberry/api-server'
import { isNativeClientTransportRequest } from '@modules/request-client-info'
import {
  attachExperienceSeriesPreviews,
  readExperienceSeries,
} from '@services/posts/experience-series-read'
import type { PrivateUser } from '@services/users/types'
import type { Post } from '@voucha/types/entities/post'
import type { ExperienceSeriesMember } from '@voucha/types/entities/experience'
import { getPrivateExperienceSubject } from '@services/experiences/subjects'
import { setPublicCacheHeaders } from './cache-headers.mts'
import { nativePostResponse } from './native-experience-response.mts'

export async function postListWithExperienceSeries<T extends Post | null | undefined>(
  ctx: Context,
  currentUser: PrivateUser | null | undefined,
  rawPosts: Promise<T[]>,
  allowPublicCache: boolean,
) {
  if (isNativeClientTransportRequest(ctx.req)) return { posts: rawPosts }
  const posts = rawPosts.then(rows => attachExperienceSeriesPreviews(currentUser, rows))
  if (!currentUser && allowPublicCache) {
    // A preview embeds other posts whose visibility can change independently of this list.
    if (!(await posts).some(post => post?.experience_series_preview?.length))
      setPublicCacheHeaders(ctx)
  }
  return { posts }
}

export function postDetailExperienceFields(
  ctx: Context,
  currentUser: PrivateUser | null | undefined,
  post: Post,
  response: Record<string, unknown>,
  canUpdatePost: boolean,
) {
  const experienceSubject = isNativeClientTransportRequest(ctx.req)
    ? undefined
    : getPrivateExperienceSubject(currentUser, post)
  return {
    post: Promise.resolve(experienceSubject).then(subject =>
      postDetailWithExperienceSeries(
        ctx,
        currentUser,
        post,
        response,
        canUpdatePost,
        Boolean(subject),
      ),
    ),
    experience_subject: experienceSubject,
  }
}

async function postDetailWithExperienceSeries(
  ctx: Context,
  currentUser: PrivateUser | null | undefined,
  post: Post,
  response: Record<string, unknown>,
  canUpdatePost: boolean,
  hasActiveSubject: boolean,
) {
  if (post.post_type !== 'experience' || isNativeClientTransportRequest(ctx.req)) {
    return nativePostResponse(ctx, response)
  }
  const rows = await readExperienceSeries(currentUser, [post.id], 'detail')
  const previous: ExperienceSeriesMember[] = []
  const next: ExperienceSeriesMember[] = []
  for (const { direction, id, title, slug } of rows) {
    if (id === null || title === null || direction === 'latest') continue
    const members = direction === 'previous' ? previous : next
    members.push({ id, title, slug })
  }
  return {
    ...response,
    ...(hasActiveSubject &&
      currentUser?.id === post.created_by_id &&
      !post.archived_at && { can_add_experience_follow_up: true }),
    ...(canUpdatePost && rows.length > 0 && { experience_series_anonymity_locked: true }),
    ...(currentUser && rows.length > 0 && { can_follow_experience_series: true }),
    experience_series_neighbors: { previous, next },
  }
}
