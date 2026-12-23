import { test, expect } from '../../helpers/test.mts'
import {
  chunkItems,
  countDynamicParts,
  discoverAppRoutePatterns,
  MALFORMED_LINK_VIEWERS,
  MALFORMED_LINKS_PER_TEST,
  malformedLink,
} from '../../helpers/route-sweep/index.mts'

const paths = discoverAppRoutePatterns()
  .filter(pattern => countDynamicParts(pattern) > 0)
  .map(malformedLink)
const batches = chunkItems(paths, MALFORMED_LINKS_PER_TEST)

for (const viewer of MALFORMED_LINK_VIEWERS) {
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
