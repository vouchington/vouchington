import { describe, expect, it, vi } from 'vitest'
import type { Context } from '@jongleberry/api-server'
import {
  experienceCommunityRequest,
  experienceCommunityWire,
  experienceFeedWire,
  experienceTopicWire,
  nativePostResponse,
  resolvePostsWire,
} from './native-experience-response.mts'
import type { PostsResponseInput } from './v1/posts/posts-routes/posts-response-types.mts'

function requestContext(client: 'swift' | 'web' = 'swift'): Context {
  const platform = client === 'swift' ? 'ios' : 'web'
  return {
    req: {
      headers: {
        'x-voucha-client': client,
        'x-voucha-platform': platform,
        'x-voucha-app-version': 'test',
      },
    },
    query: { post_types: 'discussion,data_point' },
    set: vi.fn<Context['set']>(),
  } as unknown as Context
}

describe('native experience REST response adapters', () => {
  it('adapts streamed feed records and results only for native transport', async () => {
    const nativeContext = requestContext()
    const output = {
      posts: Promise.resolve({
        post1: { post_type: 'experience', experience_template_key: 'credit_card' },
        post2: { post_type: 'discussion', markdown: 'experience is ordinary text' },
      }),
      results: Promise.resolve([{ post_type: 'experience' }, { post_type: 'review' }]),
      private_texts: { post1: 'experience_template_key is opaque text' },
    }
    const nativeOutput = experienceFeedWire(nativeContext, output)
    expect(vi.mocked(nativeContext.set)).toHaveBeenCalledWith('Cache-Control', 'private, no-store')
    await expect(nativeOutput.posts).resolves.toEqual({
      post1: { post_type: 'data_point', data_point_vertical: 'credit_card' },
      post2: { post_type: 'discussion', markdown: 'experience is ordinary text' },
    })
    await expect(nativeOutput.results).resolves.toEqual([
      { post_type: 'data_point' },
      { post_type: 'review' },
    ])
    expect(nativeOutput.private_texts).toEqual(output.private_texts)

    const noPosts = { results: [] }
    expect(experienceFeedWire(nativeContext, noPosts)).toBe(noPosts)
    expect(experienceFeedWire(requestContext('web'), output)).toBe(output)

    const invalidShape = experienceFeedWire(nativeContext, {
      posts: Promise.resolve([]),
      results: Promise.resolve(null),
    })
    await expect(invalidShape.posts).resolves.toEqual([])
    await expect(invalidShape.results).resolves.toBeNull()
  })

  it('maps topic metrics and insight names while preserving other values', async () => {
    const ctx = requestContext()
    const output = {
      topic_metrics: Promise.resolve({
        count: { discussions: 1, experiences: 2 },
        viewer_count: { experiences: 3 },
        viewer_count_capped: { experiences: true },
      }),
      topics_metrics: Promise.resolve({
        topic1: { count: { experiences: 4, reviews: 1 } },
        topic2: null,
      }),
      experience_insights: { result_count: 2 },
      unrelated: { experiences: 'opaque metadata' },
    }
    const adapted = experienceTopicWire(ctx, output) as typeof output & {
      data_point_insights?: unknown
    }
    expect(vi.mocked(ctx.set)).toHaveBeenCalledWith('Cache-Control', 'private, no-store')
    await expect(adapted.topic_metrics).resolves.toEqual({
      count: { discussions: 1, 'data-points': 2 },
      viewer_count: { 'data-points': 3 },
      viewer_count_capped: { 'data-points': true },
    })
    await expect(adapted.topics_metrics).resolves.toEqual({
      topic1: { count: { 'data-points': 4, reviews: 1 } },
      topic2: null,
    })
    expect(adapted.data_point_insights).toEqual({ result_count: 2 })
    expect(adapted).not.toHaveProperty('experience_insights')
    expect(adapted.unrelated).toEqual(output.unrelated)

    const partialMetrics = experienceTopicWire(ctx, {
      topic_metrics: { count: null, viewer_count: { discussions: 1 }, viewer_count_capped: [] },
      topics_metrics: 'no mapped metrics',
      experience_insights: null,
    })
    await expect(partialMetrics.topic_metrics).resolves.toEqual({
      count: null,
      viewer_count: { discussions: 1 },
      viewer_count_capped: [],
    })
    await expect(partialMetrics.topics_metrics).resolves.toBe('no mapped metrics')
    expect(partialMetrics).toHaveProperty('data_point_insights', null)
    const scalarMetrics = experienceTopicWire(ctx, { topic_metrics: 'no mapped metrics' })
    await expect(scalarMetrics.topic_metrics).resolves.toBe('no mapped metrics')
    expect(experienceTopicWire(requestContext('web'), output)).toBe(output)
    expect(experienceTopicWire(ctx, { topics: [] })).toEqual({ topics: [] })
  })

  it('maps the community setting only when the native wire field is present', () => {
    const ctx = requestContext()
    expect(
      experienceCommunityWire(ctx, {
        id: 'community1',
        should_allow_experience_posts: true,
        markdown: 'should_allow_experience_posts is user content',
      }),
    ).toEqual({
      id: 'community1',
      should_allow_data_point_posts: true,
      markdown: 'should_allow_experience_posts is user content',
    })
    expect(experienceCommunityWire(ctx, { id: 'community2' })).toEqual({ id: 'community2' })
    expect(experienceCommunityWire(ctx, null)).toBeNull()

    const canonical = { id: 'community1', should_allow_experience_posts: true }
    expect(experienceCommunityWire(requestContext('web'), canonical)).toBe(canonical)
    expect(vi.mocked(ctx.set)).toHaveBeenCalledWith('Cache-Control', 'private, no-store')
  })

  it('normalizes the native community setting without touching canonical or unrelated input', () => {
    const legacy = { should_allow_data_point_posts: true, name: 'A data_point group' }
    expect(experienceCommunityRequest(requestContext(), legacy)).toEqual({
      should_allow_experience_posts: true,
      name: 'A data_point group',
    })
    const canonical = { should_allow_experience_posts: false, should_allow_data_point_posts: true }
    expect(experienceCommunityRequest(requestContext(), canonical)).toEqual({
      should_allow_experience_posts: false,
    })
    expect(experienceCommunityRequest(requestContext(), { name: 'No flag' })).toEqual({
      name: 'No flag',
    })
    expect(experienceCommunityRequest(requestContext(), null)).toBeNull()
    expect(experienceCommunityRequest(requestContext('web'), legacy)).toBe(legacy)
  })

  it('normalizes native post search and shapes streamed results and detail posts', async () => {
    const ctx = requestContext()
    const wire = resolvePostsWire(ctx)
    expect(wire.isNative).toBe(true)
    expect(wire.query).toEqual({ post_types: 'discussion,experience' })
    const output = wire.response({
      results: Promise.resolve([{ post_type: 'experience' }]),
      posts: Promise.resolve({ post1: { post_type: 'experience' } }),
    } as unknown as PostsResponseInput)
    await expect(output.results).resolves.toEqual([{ post_type: 'data_point' }])
    await expect(output.posts).resolves.toEqual({ post1: { post_type: 'data_point' } })

    const webCtx = requestContext('web')
    const webWire = resolvePostsWire(webCtx)
    const webOutput = { results: [], posts: {} } as unknown as PostsResponseInput
    expect(webWire.isNative).toBe(false)
    expect(webWire.query).toBe(webCtx.query)
    expect(webWire.response(webOutput)).toBe(webOutput)

    const nativePost = { post_type: 'experience', experience_template_key: 'bank_account' }
    expect(nativePostResponse(ctx, nativePost)).toEqual({
      post_type: 'data_point',
      data_point_vertical: 'bank_account',
    })
    expect(vi.mocked(ctx.set)).toHaveBeenCalledWith('Cache-Control', 'private, no-store')
    const canonicalPost = { post_type: 'experience' }
    expect(nativePostResponse(webCtx, canonicalPost)).toBe(canonicalPost)
  })
})
