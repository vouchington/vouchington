import type { Context } from '@jongleberry/api-server'
import { isNativeClientTransportRequest } from '@modules/request-client-info'
import {
  normalizeNativeExperiencePostQuery,
  nativeExperiencePostResponse,
  nativeExperiencePostsRecord,
} from '@modules/request-client-info/native-experience-wire'
import type { PostsResponseInput } from './posts-response-types.mts'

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
