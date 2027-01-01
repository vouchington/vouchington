import { randomUUID } from 'node:crypto'
import { describe, expect, it, onTestFinished } from 'vitest'
import {
  createTestUser,
  getEntityRelation,
  insertEntityRelation,
  insertTestUrl,
  insertTestUrlHostname,
} from '@voucha/test-helpers'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { removeUrlVouches } from './remove-url-vouches.mts'
import { bookmarksWorkConfig } from './work-limits.mts'

const VOUCH = 'relation__user__vouch__url'

describe('removeUrlVouches', () => {
  it('keeps going until no vouch on the page is left', async () => {
    onTestFinished(
      overrideDynamicConfigFieldsForTest(bookmarksWorkConfig, { url_vouch_removal_batch_size: 1 }),
    )
    const user = await createTestUser()
    const host = `link-${randomUUID()}.com`
    const hostnameId = await insertTestUrlHostname({ hostname: host, is_crawlable: true })
    const pageId = await insertTestUrl({ url: `https://${host}/page`, hostnameId })
    const variantId = await insertTestUrl({
      url: `https://${host}/variant`,
      hostnameId,
      canonicalUrlId: pageId,
    })
    await insertEntityRelation(VOUCH, user.id, pageId)
    await insertEntityRelation(VOUCH, user.id, variantId)

    await removeUrlVouches(user, pageId)

    for (const urlId of [pageId, variantId])
      expect(await getEntityRelation(VOUCH, user.id, urlId)).toMatchObject([
        { deleted_at: expect.any(Date) },
      ])
  })
})
