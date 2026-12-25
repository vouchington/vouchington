import { setPublicCacheHeaders } from '@voucha/api/cache-headers'
import { clampAnonLimit, getPaginationLimits } from '@services/pagination'
import app from '@voucha/api/app'
import type { Context } from '@jongleberry/api-server'
import {
  getPostElectionByIdCached,
  getPostElectionByIdCachedBatch,
  getPostMetricsByAnyCachedBatch,
} from '@services/entity-fetch'
import { getPostIdsCached } from '@services/entity-fetch/search-caches'
import { resolvePublicLocalizationBatch } from '@services/localization/resolve'
import {
  preparePostsSearchParams,
  resolvePostsSearchParams,
  toSignedOutSearchQuery,
} from '@services/search-params'
import { DEFAULT_UI_LOCALE } from '@ts-shared/languages/ui-locales'

import { toFrontmatter } from '@modules/utils'
import {
  getAnonymousPostRowsByIdsCached,
  getAnonymousPostSnapshotByAnyCached,
} from '@services/posts/anonymous-snapshot'
import type { Post } from '@services/posts/types'
import { linkUserText } from './markdown-link.mts'
import { canIndexMarkdownPost, getPostUrl } from './post-markdown.mts'

const MD_CONTENT_TYPE = 'text/markdown; charset=utf-8'
const UNTITLED_POST_KEYS = new Map<string, string>([
  ['article', 'shared.untitledPost.article'],
  ['blog_post', 'shared.untitledPost.blog_post'],
  ['experience', 'shared.untitledPost.experience'],
  ['discussion', 'shared.untitledPost.discussion'],
  ['link', 'shared.untitledPost.link'],
  ['review', 'shared.untitledPost.review'],
  ['story', 'shared.untitledPost.story'],
])

function getUntitledPostLabels(): Record<string, unknown> {
  return resolvePublicLocalizationBatch({
    consumer: 'web',
    locales: [DEFAULT_UI_LOCALE],
    selectors: ['shared.untitledPost.*'],
  }).messages
}

function getMarkdownPostTitle(
  post: Post,
  getLabels: () => Record<string, unknown> = getUntitledPostLabels,
): string {
  const title = post.title?.trim()
  if (title) return title
  const key = UNTITLED_POST_KEYS.get(post.post_type ?? '') ?? 'shared.untitledPost.discussion'
  const label = getLabels()[key]
  if (typeof label !== 'string') throw new TypeError(`Expected plain catalog copy for ${key}`)
  return label
}

function sendMarkdown(ctx: Context, content: string): void {
  ctx.response.buffer(Buffer.from(content, 'utf8'), MD_CONTENT_TYPE)
}

function getPostMarkdownBody(post: Post): string {
  if (post.post_type === 'story') return post.ai_summary_markdown || post.markdown
  return post.markdown
}

function parseTypeConstraint(value: unknown): string[] {
  if (typeof value !== 'string') return []
  return value.split(',').flatMap(v => {
    const trimmed = v.trim()
    return trimmed ? [trimmed] : []
  })
}

app.route('/md/posts').get(async (ctx: Context) => {
  const prepared = preparePostsSearchParams(
    toSignedOutSearchQuery(ctx.query),
    getPaginationLimits(25),
  )
  const { shouldReturnEmpty, searchOptions } = await resolvePostsSearchParams(prepared, {
    anonymous: true,
  })
  searchOptions.limit = clampAnonLimit(searchOptions.limit)
  searchOptions.omitLimit = false

  setPublicCacheHeaders(ctx)

  if (shouldReturnEmpty) {
    const frontmatter = toFrontmatter({
      has_next_page: false,
      end_cursor: null,
      start_cursor: null,
    })
    sendMarkdown(ctx, `${frontmatter}\n\nNo posts found.\n`)
    return
  }

  const result = await getPostIdsCached(searchOptions)
  const postIds = result.results.map((r: { id: string }) => r.id)

  const [postRows, metrics, elections] = await Promise.all([
    getAnonymousPostRowsByIdsCached(postIds, 'discovery'),
    getPostMetricsByAnyCachedBatch(postIds),
    getPostElectionByIdCachedBatch(postIds),
  ])
  const posts = postRows.map(row => row.post)

  const metricsMap = new Map(metrics.flatMap(m => (m ? [[m.id, m] as const] : [])))
  const electionMap = new Map(elections.flatMap(e => (e ? [[e.id, e] as const] : [])))
  const indexablePosts = posts.flatMap(post =>
    post && canIndexMarkdownPost(post, electionMap.get(post.id)) ? [post] : [],
  )

  const frontmatter = toFrontmatter({
    has_next_page: result.page_info.has_next_page,
    end_cursor: result.page_info.end_cursor,
    start_cursor: result.page_info.start_cursor,
  })

  const lines: string[] = [frontmatter, '']
  let untitledLabels: Record<string, unknown> | undefined
  const getLabels = () => (untitledLabels ??= getUntitledPostLabels())

  for (const post of indexablePosts) {
    const url = getPostUrl(post)
    const m = metricsMap.get(post.id)
    lines.push(`## ${linkUserText(getMarkdownPostTitle(post, getLabels), url)}`)
    lines.push('')
    lines.push(`- **Type**: ${post.post_type}`)
    lines.push(`- **Created**: ${new Date(post.created_at as unknown as string).toISOString()}`)
    if (m) {
      lines.push(`- **Comments**: ${m.count.descendants}`)
    }
    lines.push('')
  }

  sendMarkdown(ctx, lines.join('\n'))
})

app.route('/md/posts/:idOrSlug').get(async (ctx: Context) => {
  // The snapshot cache is keyed by the id or slug, so a repeat request costs no resolution query.
  const { post } = await getAnonymousPostSnapshotByAnyCached(ctx.params.idOrSlug!, 'discovery')
  ctx.assert(post, 404, 'Post not found')
  const postTypes = parseTypeConstraint(ctx.query.post_types)
  ctx.assert(
    postTypes.length === 0 || postTypes.includes(post.post_type ?? ''),
    404,
    'Post not found',
  )
  const election = await getPostElectionByIdCached(post.id)
  ctx.assert(canIndexMarkdownPost(post, election), 404, 'Post not found')

  setPublicCacheHeaders(ctx)

  const url = getPostUrl(post)
  const title = getMarkdownPostTitle(post)
  const frontmatter = toFrontmatter({
    title,
    url,
    post_type: post.post_type,
    created_at:
      post.created_at != null ? new Date(post.created_at as unknown as string) : undefined,
    updated_at:
      post.updated_at != null ? new Date(post.updated_at as unknown as string) : undefined,
    slug: post.slug,
  })

  sendMarkdown(ctx, `${frontmatter}\n\n# ${title}\n\n${getPostMarkdownBody(post)}\n`)
})
