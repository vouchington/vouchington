import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { WebIntegrationClient } from '../helpers/client.mts'
import { createTestAuthCookies } from '../helpers/auth.mts'
import { PLAYWRIGHT_CHROME_UA, TEST_USER_ID } from '../helpers/constants.mts'

const workerOrigin = process.env.WEB_INTEGRATION_WORKER_ORIGIN
const traceOrigin = process.env.WEB_INTEGRATION_TRACE_ORIGIN
const artifactsDir = process.env.WEB_INTEGRATION_ARTIFACTS_DIR
const devSeedPosts = process.env.WEB_INTEGRATION_DEV_SEED_POSTS

if (!workerOrigin || !traceOrigin || !artifactsDir || !devSeedPosts) {
  throw new Error('Web integration environment is not configured')
}

const POST_PAGE_PATH: Readonly<Record<string, string>> = {
  article: 'article',
  blog_post: 'blog-post',
  experience: 'experience',
  discussion: 'discussion',
  link: 'link',
  review: 'review',
  story: 'story',
}

// The posts the dev seed created (global setup lists them). A seeded post that reads as not found,
// or whose page 404s, never reached the read path. A post type with no page mapping fails the
// suite instead of being skipped, so a new seeded type has to be mapped here.
const seededPosts = JSON.parse(devSeedPosts) as { slug: string; post_type: string }[]
const unmappedTypes = [
  ...new Set(
    seededPosts.map(post => post.post_type).filter(type => !Object.hasOwn(POST_PAGE_PATH, type)),
  ),
]
const posts = seededPosts.map(post => ({
  slug: post.slug,
  page: `/${POST_PAGE_PATH[post.post_type]}/${post.slug}`,
}))

let client: WebIntegrationClient

describe('dev seed entities are readable', () => {
  beforeEach(() => {
    client = new WebIntegrationClient(workerOrigin, traceOrigin, artifactsDir)
  })

  afterEach(() => {
    client.clearCookies()
  })

  it('seeds posts to check', () => {
    expect(posts.length).toBeGreaterThan(0)
  })

  it('seeds at least one article post', () => {
    expect(seededPosts.some(post => post.post_type === 'article')).toBe(true)
  })

  it('maps every seeded post type to a page', () => {
    expect(unmappedTypes).toEqual([])
  })

  it.each(posts)('$slug loads through the API and its page for an anonymous reader', async post => {
    const api = await client.request(`/api/v1/posts/${post.slug}`)
    expect(api.status).toBe(200)
    const page = await client.request(post.page, { userAgent: PLAYWRIGHT_CHROME_UA })
    expect(page.status).toBe(200)
  })

  it.each(posts)('$slug loads through the API for a signed-in member', async post => {
    const cookies = await createTestAuthCookies(TEST_USER_ID, PLAYWRIGHT_CHROME_UA)
    client.setCookie('dt', cookies.dt!)
    client.setCookie('st', cookies.st!)
    const api = await client.request(`/api/v1/posts/${post.slug}`, {
      userAgent: PLAYWRIGHT_CHROME_UA,
    })
    expect(api.status).toBe(200)
  })
})
