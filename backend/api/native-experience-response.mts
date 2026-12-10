import type { PostsResponseInput } from './v1/posts/posts-routes/posts-response-types.mts'
import type { Context } from '@jongleberry/api-server'
import { isNativeClientTransportRequest } from '@modules/request-client-info'
import {
  nativeExperiencePostResponse,
  normalizeNativeExperiencePostQuery,
  nativeExperiencePostsRecord,
} from '@modules/request-client-info/native-experience-wire'
import { setPrivateNoStoreCacheHeaders } from './cache-headers.mts'

const TOPIC_METRICS = ['count', 'viewer_count', 'viewer_count_capped'] as const

export function experienceFeedWire<T extends Record<string, unknown>>(ctx: Context, output: T): T {
  if (!isNativeClientTransportRequest(ctx.req) || output.posts === undefined) return output
  setPrivateNoStoreCacheHeaders(ctx)
  return {
    ...output,
    posts: Promise.resolve(output.posts).then(value =>
      isRecord(value) ? nativeExperiencePostsRecord(value) : value,
    ),
    results: Promise.resolve(output.results).then(value =>
      Array.isArray(value) ? value.map(nativeExperiencePostResponse) : value,
    ),
  }
}

export function experiencePostsCollectionWire<T extends { results: unknown[] }>(
  ctx: Context,
  output: T,
): T {
  if (!isNativeClientTransportRequest(ctx.req)) return output
  setPrivateNoStoreCacheHeaders(ctx)
  return { ...output, results: output.results.map(nativeExperiencePostResponse) } as T
}

export function experienceTopicWire<T extends Record<string, unknown>>(ctx: Context, output: T): T {
  if (!isNativeClientTransportRequest(ctx.req)) return output
  setPrivateNoStoreCacheHeaders(ctx)
  const { topic_metrics, topics_metrics, experience_insights, ...rest } = output
  return {
    ...rest,
    ...(topic_metrics === undefined
      ? {}
      : { topic_metrics: Promise.resolve(topic_metrics).then(nativeTopicMetrics) }),
    ...(topics_metrics === undefined
      ? {}
      : {
          topics_metrics: Promise.resolve(topics_metrics).then(value =>
            isRecord(value)
              ? Object.fromEntries(
                  Object.entries(value).map(([id, metric]) => [id, nativeTopicMetrics(metric)]),
                )
              : value,
          ),
        }),
    ...(experience_insights === undefined ? {} : { data_point_insights: experience_insights }),
  } as T
}

export function experienceCommunityWire<T>(ctx: Context, community: T): T {
  if (!isNativeClientTransportRequest(ctx.req)) return community
  const output = nativeCommunityFields(community)
  if (output !== community) setPrivateNoStoreCacheHeaders(ctx)
  return output
}

function nativeCommunityFields<T>(community: T): T {
  if (!isRecord(community) || !Object.hasOwn(community, 'should_allow_experience_posts'))
    return community
  const { should_allow_experience_posts, ...rest } = community
  return { ...rest, should_allow_data_point_posts: should_allow_experience_posts } as T
}

export function experienceCommunitiesCollectionWire<T extends { results: unknown[] }>(
  ctx: Context,
  output: T,
): T {
  if (!isNativeClientTransportRequest(ctx.req)) return output
  setPrivateNoStoreCacheHeaders(ctx)
  return {
    ...output,
    results: output.results.map(nativeCommunityFields),
  } as T
}

export function experienceCommunityRequest(ctx: Context, value: unknown): unknown {
  if (!isNativeClientTransportRequest(ctx.req) || !isRecord(value)) return value
  const { should_allow_data_point_posts, ...body } = value
  if (
    should_allow_data_point_posts === undefined ||
    body.should_allow_experience_posts !== undefined
  )
    return body
  return { ...body, should_allow_experience_posts: should_allow_data_point_posts }
}

function nativeTopicMetrics(value: unknown): unknown {
  if (!isRecord(value)) return value
  const metrics = { ...value }
  for (const field of TOPIC_METRICS) {
    const counts = value[field]
    if (!isRecord(counts) || !Object.hasOwn(counts, 'experiences')) continue
    const { experiences, ...rest } = counts
    metrics[field] = { ...rest, 'data-points': experiences }
  }
  return metrics
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export function resolvePostsWire(ctx: Context) {
  const isNative = isNativeClientTransportRequest(ctx.req)
  return {
    isNative,
    query: isNative ? normalizeNativeExperiencePostQuery(ctx.query) : ctx.query,
    response(output: PostsResponseInput): PostsResponseInput {
      if (!isNative) return output
      return {
        ...output,
        results: Promise.resolve(output.results).then(results =>
          results.map(nativeExperiencePostResponse),
        ),
        posts: Promise.resolve(output.posts).then(nativeExperiencePostsRecord),
      }
    },
  }
}

export function nativePostResponse<T>(ctx: Context, post: T): T {
  if (!isNativeClientTransportRequest(ctx.req)) return post
  ctx.set('Cache-Control', 'private, no-store')
  return nativeExperiencePostResponse(post)
}
