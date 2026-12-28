import { describeCommunityListItemRoutes } from '@voucha/test-helpers/community-list-item-routes'
import {
  createRandomString,
  createTestUser,
  insertTestCommunityListItem,
  insertTestUrl,
  insertTestUrlHostname,
} from '@voucha/test-helpers'
import { createRequest } from '@voucha/test-helpers/api/server'
import { settleCacheFills } from '@voucha/test-helpers/settle-cache-fills'
import { updateUrlHostname } from '@services/urls-hostnames/update'
import { expect, it } from 'vitest'

describeCommunityListItemRoutes({
  segment: 'urls',
  itemType: 'url',
  bodyKey: 'url_id',
  createEntityId: async random => {
    const hostnameId = await insertTestUrlHostname({ hostname: `url-item-${random}.example.com` })
    return insertTestUrl({ url: `https://url-item-${random}.example.com/page`, hostnameId })
  },
  registerAdditional: context => {
    it('keeps the nested hostname current after an edit without exposing its introduction date', async () => {
      const { community } = context()
      const hostname = `url-edit-${createRandomString(8)}.example.com`
      const hostnameId = await insertTestUrlHostname({ hostname, is_crawlable: true })
      const id = await insertTestUrl({ url: `https://${hostname}/page`, hostnameId })
      await insertTestCommunityListItem({
        communityId: community.id,
        itemType: 'url',
        entityId: id,
      })
      const staff = createRequest()
      await staff.authenticateAs(await createTestUser({ administrator: true }))
      const readHostname = async () => {
        const { body } = await staff
          .get(`/api/v1/communities/${community.slug}/list-items/urls`)
          .expect(200)
        return body.urls[id].hostname
      }
      const before = await settleCacheFills(readHostname)
      expect(before).toMatchObject({ id: hostnameId, is_crawlable: true })
      expect(before).not.toHaveProperty('publicly_introduced_at')
      await updateUrlHostname(hostnameId, { is_crawlable: false })
      const after = await readHostname()
      expect(after).toMatchObject({ id: hostnameId, is_crawlable: false })
      expect(after).not.toHaveProperty('publicly_introduced_at')
    })
  },
})
