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
import { parsePostsSearchParams, toSignedOutSearchQuery } from '@services/search-params'

import { toFrontmatter } from '@modules/utils'
import {
  getAnonymousPostRowsByIdsCached,
  getAnonymousPostSnapshotByAnyCached,
} from '@services/posts/anonymous-snapshot'
import type { Post } from '@services/posts/types'
import { DEFAULT_UI_LOCALE } from '@ts-shared/languages/ui-locales'
import { POST_PAGE_SEGMENTS } from '@ts-shared/utils/post-paths'
import { markdownCopy } from './markdown-copy.mts'
import { linkUserText } from './markdown-link.mts'
import { canIndexMarkdownPost, getPostUrl } from './post-markdown.mts'

const MD_CONTENT_TYPE = 'text/markdown; charset=utf-8'

function sendMarkdown(ctx: Context, content: string): void {
  ctx.response.buffer(Buffer.from(content, 'utf8'), MD_CONTENT_TYPE)
}

/** These documents are in English, so the label for a post without a title is too. */
function getPostHeading(post: Post): string {
  return (
    post.title?.trim() ||
    markdownCopy(DEFAULT_UI_LOCALE, ['shared.untitledPost.*'])(
      `shared.untitledPost.${post.post_type}`,
    )
  )
}

function getPostMarkdownBody(post: Post): string {
  if (post.post_type === 'story') return post.ai_summary_markdown || post.markdown
  return post.markdown
}

/** Every post list with a `.md` URL, and the type it is limited to. */
const POST_LIST_TYPES = {
  '/articles.md': 'article',
  '/blog.md': 'blog_post',
  '/discussions.md': 'discussion',
  '/experiences.md': 'experience',
  '/reviews.md': 'review',
  '/stories.md': 'story',
} as const

app.route('/md/posts').get(ctx => sendPostList(ctx, ctx.query))
app.route('/posts.md').get(ctx => sendPostList(ctx, ctx.query))
for (const [path, postType] of Object.entries(POST_LIST_TYPES)) {
  app.route(path).get(ctx => sendPostList(ctx, { ...ctx.query, post_types: postType }))
}

app.route('/md/posts/:idOrSlug').get(ctx => sendPost(ctx))
for (const [postType, segment] of Object.entries(POST_PAGE_SEGMENTS)) {
  app.route(`/${segment}/:idOrSlug.md`).get(ctx => sendPost(ctx, postType))
}

async function sendPostList(ctx: Context, query: Context['query']): Promise<void> {
  const { shouldReturnEmpty, searchOptions } = await parsePostsSearchParams(
    toSignedOutSearchQuery(query),
    getPaginationLimits(25),
    { anonymous: true },
  )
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

  for (const post of indexablePosts) {
    const url = getPostUrl(post)
    const m = metricsMap.get(post.id)
    lines.push(`## ${linkUserText(getPostHeading(post), url)}`)
    lines.push('')
    lines.push(`- **Type**: ${post.post_type}`)
    lines.push(`- **Created**: ${new Date(post.created_at as unknown as string).toISOString()}`)
    if (m) {
      lines.push(`- **Comments**: ${m.count.descendants}${m.count_capped.descendants ? '+' : ''}`)
    }
    lines.push('')
  }

  sendMarkdown(ctx, lines.join('\n'))
}

/** With `postType`, a post of another type is not found, as on that type's web page. */
async function sendPost(ctx: Context, postType?: string): Promise<void> {
  // The snapshot cache is keyed by the id or slug, so a repeat request costs no resolution query.
  const { post } = await getAnonymousPostSnapshotByAnyCached(ctx.params.idOrSlug!, 'discovery')
  ctx.assert(post, 404, 'Post not found')
  ctx.assert(!postType || post.post_type === postType, 404, 'Post not found')
  const election = await getPostElectionByIdCached(post.id)
  ctx.assert(canIndexMarkdownPost(post, election), 404, 'Post not found')

  setPublicCacheHeaders(ctx)

  const url = getPostUrl(post)
  const title = getPostHeading(post)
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
}
