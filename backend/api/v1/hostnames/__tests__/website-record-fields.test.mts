import { beforeAll, describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createTestUser,
  insertEntityRelation,
  insertTestCommunity,
  insertTestCommunityListItem,
} from '@voucha/test-helpers'
import { addUrl } from '@services/urls'
import { upsertUrlHostnames } from '@services/urls-hostnames/upsert'

const PUBLIC_KEYS = ['__entity_type', 'hostname', 'id', 'topic_id']
const STAFF_KEYS = [
  ...PUBLIC_KEYS,
  'is_blocked',
  'is_crawlable',
  'should_follow_link_rel',
  'should_skip_web_risk',
].toSorted()

describe('website record fields in list and page replies', () => {
  const visitor = createRequest()
  const member = createRequest()
  const staff = createRequest()
  let communityId: string
  let memberId: string
  let hostnameId: string
  let urlId: string

  beforeAll(async () => {
    const [user, admin] = await Promise.all([
      createTestUser(),
      createTestUser({ administrator: true }),
    ])
    memberId = user.id
    await member.authenticateAs(user)
    await staff.authenticateAs(admin)

    const suffix = crypto.randomUUID()
    const domain = `record-${suffix}.example.com`
    hostnameId = (await upsertUrlHostnames(user.id, [domain])).get(domain)!
    const url = await addUrl(null, `https://${domain}/page`, { content_type: 'text/html' })
    urlId = url!.id

    const community = await insertTestCommunity({
      createdById: user.id,
      name: `Website record ${suffix}`,
      slug: `website-record-${suffix}`,
    })
    communityId = community.id
    await insertTestCommunityListItem({ communityId, itemType: 'url', entityId: urlId })
    await insertTestCommunityListItem({
      communityId,
      itemType: 'url_hostname',
      entityId: hostnameId,
    })
    await insertEntityRelation('relation__user__save__url', memberId, urlId)
    await insertEntityRelation('relation__user__block__url_hostname', memberId, hostnameId)
  })

  const readers = [
    ['a signed-out visitor', visitor, PUBLIC_KEYS],
    ['a member', member, PUBLIC_KEYS],
    ['staff', staff, STAFF_KEYS],
  ] as const

  describe.each(readers)('for %s', (_name, request, keys) => {
    it('returns the fields in the community URL list', async () => {
      const response = await request
        .get(`/api/v1/communities/${communityId}/list-items/urls`)
        .expect(200)
      expect(Object.keys(response.body.urls[urlId].hostname).toSorted()).toEqual(keys)
    })

    it('returns the fields in the community domain list', async () => {
      const response = await request
        .get(`/api/v1/communities/${communityId}/list-items/domains`)
        .expect(200)
      expect(Object.keys(response.body.url_hostnames[hostnameId]).toSorted()).toEqual(keys)
    })

    it('returns the fields in the top URLs of the domain page', async () => {
      const response = await request.get(`/api/v1/hostnames/${hostnameId}`).expect(200)
      const [top] = response.body.top_urls
      expect(top.id).toBe(urlId)
      expect(Object.keys(top.hostname).toSorted()).toEqual(keys)
    })
  })

  describe.each(readers.slice(1))('for %s', (_name, request, keys) => {
    it('returns the fields in the saved URL list', async () => {
      const response = await request.get(`/api/v1/users/${memberId}/urls/saved`).expect(200)
      expect(Object.keys(response.body.results[0].hostname).toSorted()).toEqual(keys)
    })

    it('returns the fields in the blocked domain list', async () => {
      const response = await request.get(`/api/v1/users/${memberId}/domains/blocked`).expect(200)
      expect(Object.keys(response.body.results[0]).toSorted()).toEqual(keys)
    })
  })
})
