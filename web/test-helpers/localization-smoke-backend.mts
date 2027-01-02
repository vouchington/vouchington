import { createServer } from 'node:http'
import type { HackerNewsConfig } from '../lib/hacker-news-config'
import { localizationGetResult } from '../../backend/services/localization/resolve.mts'
import { headerValue } from '../../backend/services/localization/query.mts'

const port = Number(process.argv[2])
const host = process.argv[3] ?? '127.0.0.1'
if (!Number.isInteger(port) || port < 1 || port > 65_535) {
  throw new TypeError('Smoke backend port must be a TCP port')
}

// The Explore index only needs root layout config and localization. Leave the
// plans catalog unavailable to exercise a real fallback render in the same build.
const layoutConfig = new Map<string, object>([
  [
    '/api/v1/content-limits',
    {
      post_images_max: 4,
      post_markdown_max_length: 1000,
      review_experience_links_max_items: 5,
      copyright_claimant_targets_max: 6,
      follower_distribution_recipients_max: 7,
      reader: {
        empty_page_limit: 5,
        inline_page_size: 10,
        compact_page_size: 25,
        read_batch_size: 25,
        read_delay_ms: 200,
        scroll_window_ms: 800,
        max_jump_percent: 150,
      },
    },
  ],
  [
    '/api/v1/posts',
    {
      results: [],
      posts: {},
      posts_metrics: {},
      page_info: { end_cursor: null, has_next_page: false },
    },
  ],
  ['/api/v1/feature-flags', { flags: {}, overrides: {} }],
  ['/api/v1/captcha-config', { always_approve: false }],
])

const server = createServer((request, response) => {
  const url = new URL(request.url ?? '/', `http://127.0.0.1:${port}`)
  if (url.pathname === '/api/v1/email-unsubscribe/preview') {
    response
      .writeHead(200, { 'content-type': 'application/json' })
      .end(JSON.stringify({ category: 'news_digest' }))
    return
  }
  if (url.pathname === '/api/v1/topics/former-topic') {
    response.writeHead(200, { 'content-type': 'application/json' }).end(
      JSON.stringify({
        topic: { topic_type: 'topic', slug: 'current-topic', name: 'Current topic' },
        topic_redirect: { source_topic_type: 'topic' },
      }),
    )
    return
  }
  if (url.pathname === '/api/v1/posts/missing-post' && request.method === 'HEAD') {
    response.writeHead(404).end()
    return
  }
  if (request.method !== 'GET') {
    response.writeHead(405).end()
    return
  }
  if (url.pathname === '/health') {
    response.writeHead(200).end('ready')
    return
  }
  const layout = layoutConfig.get(url.pathname)
  if (layout) {
    response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(layout))
    return
  }
  if (url.pathname === '/api/v1/hacker-news-config') {
    const config: HackerNewsConfig = { references_visible: true, post_time_range_cap: '1y' }
    response.setHeader('Content-Type', 'application/json; charset=utf-8')
    response.setHeader('Cache-Control', 'private, no-store')
    response.writeHead(200).end(JSON.stringify(config))
    return
  }
  if (url.pathname !== '/api/v1/localization') {
    response.writeHead(404).end()
    return
  }
  try {
    const result = localizationGetResult(
      Object.fromEntries(url.searchParams),
      headerValue(request.headers['if-none-match']),
    )
    response.setHeader('Content-Type', 'application/json; charset=utf-8')
    response.setHeader('ETag', result.etag)
    response.setHeader('Cache-Control', 'public')
    response.writeHead(result.status).end(result.body)
  } catch (err) {
    console.error(err)
    response.writeHead(500).end()
  }
})

server.listen(port, host)
