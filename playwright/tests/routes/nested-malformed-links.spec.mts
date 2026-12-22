import { test, expect, protectPlaywrightHookTimeouts } from '../../helpers/test.mts'
import { ADMIN_AUTH_STATE, AUTH_STATE } from '../../helpers/auth-state.mts'
import { insertTestRssFeed } from '../../helpers/insert-test-rss-feed.mts'
import { insertTestTopic } from '../../helpers/insert-test-topic.mts'
import {
  chunkItems,
  discoverAppRoutePatterns,
  isNestedRoutePattern,
  nestedLinkParent,
  nestedMalformedLink,
  resolveNestedLinkParent,
  SEEDED_ROUTE_SWEEP_DEFAULTS,
} from '../../helpers/route-sweep/index.mts'
import { createTestPost } from '../../../backend/test-helpers/entities/create-test-entities.mts'
import { randomSuffix } from 'vouchington-tooling/playwright'

// malformed-links.spec.mts makes every part impossible, so a missing parent can answer first. Here
// the parent is real, as in a link that was cut off at the end.
const IMPOSSIBLE_VALUE = 'not%20a%20real%20value'
const ROUTES_PER_TEST = 15

const allPatterns = discoverAppRoutePatterns()
// Fediverse instances are off by default, so no instance page can be a real parent.
const patterns = allPatterns.filter(
  pattern => isNestedRoutePattern(pattern) && !pattern.startsWith('/instance/'),
)
const parentPages = [...new Set(patterns.map(nestedLinkParent))].filter(parent =>
  allPatterns.includes(parent),
)
const batches = chunkItems(patterns, ROUTES_PER_TEST)
const parents: Record<string, string> = {}

test.beforeAll(async () => {
  protectPlaywrightHookTimeouts(test.info())
  const suffix = `nested-link-${randomSuffix()}`
  const [bankAccount, source, link] = await Promise.all([
    insertTestTopic(`Bank ${suffix}`, `bank-${suffix}`, 'bank_account'),
    insertTestTopic(`Source ${suffix}`, `source-${suffix}`, 'rss_feed'),
    createTestPost({
      title: `Link ${suffix}`,
      post_type: 'link',
      url: `https://example.com/${suffix}`,
    }),
  ])
  const feed = await insertTestRssFeed(source.id, suffix)
  const { landingUsername, popularCommunitySlug } = SEEDED_ROUTE_SWEEP_DEFAULTS
  Object.assign(parents, {
    '/bank-account/[id]': `/bank-account/${bankAccount.id}`,
    '/landing/[idOrUsername]': `/landing/${landingUsername}`,
    '/link/[id]': `/link/${link.id}`,
    '/messages/modmail/[communitySlug]': `/messages/modmail/${popularCommunitySlug}`,
    '/source/[id]': `/source/${source.id}`,
    '/url/[urlValue]': `/url/${encodeURIComponent(`https://${feed.hostname}/feed.xml`)}`,
  })
})

const viewers = [
  { name: 'signed out', storageState: { cookies: [], origins: [] } },
  { name: 'member', storageState: AUTH_STATE },
  { name: 'administrator', storageState: ADMIN_AUTH_STATE },
]

for (const viewer of viewers) {
  test.describe(viewer.name, () => {
    test.use({ storageState: viewer.storageState })

    for (const [index, batch] of batches.entries()) {
      const batchName = `batch ${index + 1} of ${batches.length}`

      test.describe(batchName, () => {
        test('a malformed last part never answers with a server error', async ({ page }) => {
          for (const pattern of batch) {
            const path = nestedMalformedLink(pattern, parents, IMPOSSIBLE_VALUE)
            const response = await page.request.get(path)
            expect.soft(response.status(), path).toBeLessThan(500)
          }
        })
      })
    }
  })
}

test.describe('parents', () => {
  test.use({ storageState: ADMIN_AUTH_STATE })

  test('every parent used above is a real page', async ({ page }) => {
    for (const parent of parentPages) {
      const path = resolveNestedLinkParent(parent, parents)
      const response = await page.request.get(path)
      expect.soft(response.status(), path).toBe(200)
    }
  })
})
