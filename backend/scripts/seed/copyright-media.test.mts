import { createCopyrightSeedInputsForTest } from '@voucha/test-helpers/copyright-seed'
import { createTestUser } from '@voucha/test-helpers'
import { ensureTestReconciliationBloomFilters } from '@voucha/test-helpers/bloom-repair-live-filters'
import { entityCacheBloomFilters } from '@services/entity-cache/bloom-filter-instances'
import { normalizeKey } from '@ts-shared/utils/strings'
import { describe, expect, it } from 'vitest'
import { seedCopyrightMedia } from './copyright-media.mts'

describe('seedCopyrightMedia', () => {
  it('adds the post id and slug to the posts bloom filter, so the public read does not 404', async () => {
    await ensureTestReconciliationBloomFilters()
    const poster = await createTestUser()
    const context = await createCopyrightSeedInputsForTest()

    await seedCopyrightMedia(poster.id, context)

    const slug = `${context.identity.namespace}-hosted-photo`
    await expect(
      entityCacheBloomFilters.posts.mexists([
        normalizeKey(context.identity.postId),
        normalizeKey(slug),
      ]),
    ).resolves.toEqual([true, true])
  })
})
