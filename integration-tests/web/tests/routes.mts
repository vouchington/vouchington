import { readFollowersStream } from '../helpers/follow-list-stream.mts'
import { createTestUser } from '../../../backend/test-helpers/entities/users.mts'
import { updateUserFields } from '../../../backend/services/users/update-fields.mts'
import { beforeEach, describe, expect, it } from 'vitest'
import { WebIntegrationClient } from '../helpers/client.mts'
import { parseHtml } from '../helpers/html-assertions.mts'
import { PLAYWRIGHT_CHROME_UA, SEEDED_IDS, TEST_USER_USERNAME } from '../helpers/constants.mts'
import {
  authenticateAdminWithVerifiedMfa,
  authenticateTestUserWithDirectSessionTokens,
  expectManualRedirectPath,
  getManualRedirectLocation,
} from '../helpers/routing-assertions.mts'

const workerOrigin = process.env.WEB_INTEGRATION_WORKER_ORIGIN
const traceOrigin = process.env.WEB_INTEGRATION_TRACE_ORIGIN
const artifactsDir = process.env.WEB_INTEGRATION_ARTIFACTS_DIR

if (!workerOrigin || !traceOrigin || !artifactsDir) {
  throw new Error('Web integration environment is not configured')
}

let client: WebIntegrationClient

describe('web route tests', () => {
  beforeEach(() => {
    client = new WebIntegrationClient(workerOrigin, traceOrigin, artifactsDir)
  })

  describe('consolidated topic routes', () => {
    const topics = [
      ['card', SEEDED_IDS.topic],
      ['rewards-program', SEEDED_IDS.rewardsProgram],
      ['rewards-program-status', SEEDED_IDS.rewardsProgramStatus],
      ['referral-program', SEEDED_IDS.referralProgram],
      ['topic', SEEDED_IDS.genericTopic],
    ] as const

    it('opens Experiences at the canonical topic slug', async () => {
      await expectManualRedirectPath(
        client,
        workerOrigin,
        `/card/${SEEDED_IDS.topic}`,
        '/card/chase-sapphire-preferred/experiences',
      )
    })

    it.each(
      topics.flatMap(([slug, id]) =>
        (['discussions', 'reviews', 'experiences'] as const).map(tab => ({ id, slug, tab })),
      ),
    )('$slug/$tab loads', async ({ id, slug, tab }) => {
      const response = await client.request(`/${slug}/${id}/${tab}`)
      expect(response.status).toBe(200)
      const html = await response.text()
      expect(parseHtml(html, response.url).querySelector('h1')).toBeTruthy()
    })

    it('invalid topic slug returns 404', async () => {
      const response = await client.request(`/invalid-type/${SEEDED_IDS.topic}/discussions`)
      expect(response.status).toBe(404)
    })
  })

  describe('consolidated post routes', () => {
    it.each([
      ['review detail', `/review/${SEEDED_IDS.review}`],
      ['discussion detail', `/discussion/${SEEDED_IDS.discussion}`],
      ['experience detail', `/experience/${SEEDED_IDS.experience}`],
    ] as const)('%s loads', async (label, path) => {
      const result = await client.loadPage(path, `route-${label.replaceAll(' ', '-')}`)
      expect(result.response.status).not.toBe(404)
    })

    it.each([
      ['invalid post slug', `/invalid-post/${SEEDED_IDS.discussion}`],
      ['wrong post type', `/review/${SEEDED_IDS.discussion}`],
    ] as const)('%s returns 404', async (_label, path) => {
      const response = await client.request(path)
      expect(response.status).toBe(404)
    })

    it('post edit page redirects to login when unauthenticated', async () => {
      const path = `/review/${SEEDED_IDS.review}/edit`
      const login = new URL(await getManualRedirectLocation(client, path), workerOrigin)
      expect(login.pathname).toBe('/login')
      expect(login.search).toBe(`?next=${encodeURIComponent(path)}`)
    })

    it('invalid edit and tag routes enforce post-type routing', async () => {
      await authenticateTestUserWithDirectSessionTokens(client)

      const paths = [
        `/article/${SEEDED_IDS.discussion}/tags/topic`,
        `/blog-post/${SEEDED_IDS.discussion}/tags/topic`,
        `/story/${SEEDED_IDS.discussion}/edit`,
        `/article/${SEEDED_IDS.discussion}/edit`,
        `/blog-post/${SEEDED_IDS.discussion}/edit`,
        `/invalid-post/${SEEDED_IDS.discussion}/tags/topic`,
        `/invalid-post/${SEEDED_IDS.discussion}/edit`,
      ]

      await paths.reduce(async (previous, path) => {
        await previous
        const response = await client.request(path, { userAgent: PLAYWRIGHT_CHROME_UA })
        expect({ path, status: response.status }).toEqual({ path, status: 404 })
      }, Promise.resolve())
    })

    it('authenticated edit pages load for supported post types', async () => {
      await authenticateAdminWithVerifiedMfa(client)

      const review = await client.loadPage(
        `/review/${SEEDED_IDS.review}/edit`,
        'route-review-edit',
        {
          userAgent: PLAYWRIGHT_CHROME_UA,
        },
      )
      expect(review.response.status).not.toBe(404)
      expect(parseHtml(review.html, review.response.url).body.textContent).toContain('Edit Review')

      const experience = await client.loadPage(
        `/experience/${SEEDED_IDS.experience}/edit`,
        'route-experience-edit',
        { userAgent: PLAYWRIGHT_CHROME_UA },
      )
      expect(experience.response.status).not.toBe(404)
      expect(parseHtml(experience.html, experience.response.url).body.textContent).toContain(
        'Edit Experience',
      )
    })
  })

  describe('user list routes', () => {
    it.each([
      ['followers', `/user/${TEST_USER_USERNAME}/users/followers`],
      ['following', `/user/${TEST_USER_USERNAME}/users/following`],
    ] as const)('%s list page loads', async (_label, path) => {
      const result = await client.loadPage(path, `route-user-list-${_label}`)
      expect(result.response.status).not.toBe(404)
    })

    it('streams the heading while the followers GET is pending', async () => {
      await authenticateTestUserWithDirectSessionTokens(client)
      const { status, shell, remainder } = await readFollowersStream(client)
      expect(status).toBe(200)
      expect(shell).toMatch(/<h1[^>]*>Followers<\/h1>/)
      // The page's translation data also holds this sentence, so match the rendered paragraph.
      const emptyList = /<p[^>]*>This user does not have any followers yet\.<\/p>/
      expect(shell).not.toMatch(emptyList)
      expect(remainder).toMatch(emptyList)
    })

    it('commits a 404 before streaming a hidden following list', async () => {
      const owner = await createTestUser()
      await updateUserFields(owner.id, { follows_visibility: 'nobody' })
      await authenticateTestUserWithDirectSessionTokens(client)
      const response = await client.request(`/user/${owner.username}/users/following`, {
        userAgent: PLAYWRIGHT_CHROME_UA,
      })
      expect(response.status).toBe(404)
      expect(await response.text()).not.toMatch(/<h1[^>]*>Following<\/h1>/)
      const trace = await client.getTraceRequests(response.headers.get('x-request-id'))
      const path = `/api/v1/users/${owner.username}/users/following`
      expect(trace.filter(request => request.path.split('?')[0] === path)).toEqual([
        expect.objectContaining({ method: 'HEAD', status: 404 }),
      ])
    })

    it('user list returns 404 for unknown user', async () => {
      await authenticateTestUserWithDirectSessionTokens(client)
      const response = await client.request(`/user/nonexistent-user-xyz-000/users/followers`, {
        userAgent: PLAYWRIGHT_CHROME_UA,
      })
      expect(response.status).toBe(404)
    })
  })

  describe('deleted subscription routes', () => {
    it('deleted /my/news-sources/subscribed page returns 404', async () => {
      await authenticateTestUserWithDirectSessionTokens(client)
      const response = await client.request(`/my/news-sources/subscribed`, {
        userAgent: PLAYWRIGHT_CHROME_UA,
      })
      expect(response.status).toBe(404)
    })
  })
})
