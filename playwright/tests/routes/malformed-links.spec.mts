import { test, expect } from '../../helpers/test.mts'
import { ADMIN_AUTH_STATE, AUTH_STATE } from '../../helpers/auth-state.mts'
import { chunkItems, discoverAppRoutePatterns } from '../../helpers/route-sweep/index.mts'

// No id, slug, username, hostname or URL can contain a space, so every page has to refuse this.
const IMPOSSIBLE_VALUE = 'not%20a%20real%20value'
const ROUTES_PER_TEST = 15

const paths = discoverAppRoutePatterns()
  .filter(pattern => pattern.includes('['))
  .map(pattern => pattern.replaceAll(/\[[^\]]+\]/g, IMPOSSIBLE_VALUE))
const batches = chunkItems(paths, ROUTES_PER_TEST)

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
        test('malformed links never answer with a server error', async ({ page }) => {
          for (const path of batch) {
            const response = await page.request.get(path, { maxRedirects: 0 })
            expect.soft(response.status(), path).toBeLessThan(500)
          }
        })
      })
    }
  })
}
