import { randomUUID } from 'node:crypto'
import { beforeAll, describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createTestLandingPageLinkItem,
  insertTestUrlHostname,
  enableReferralProgramByTopicId,
  createTestReferralProgramLink,
  createTestUser,
} from '@voucha/test-helpers'
import { createProfileLink } from '@services/my/profile-links'
import { createMyLandingPage } from '@services/my/landing-pages/create'
import { insertTestReview, insertTestTopic } from '@voucha/test-helpers/entities/topics'
import type { PrivateUser } from '@services/users/types'

describe('Landing pages API', () => {
  let user: PrivateUser
  let topicId: string
  let reviewId: string
  let profileLinkId: string
  let referralLinkId: string

  beforeAll(async () => {
    user = await createTestUser()
    topicId = await insertTestTopic({
      name: `Landing Program ${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      slug: `landing-program-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      createdById: user.id,
      topicType: 'referral_program',
    })
    await enableReferralProgramByTopicId(topicId)

    reviewId = await insertTestReview({
      userId: user.id,
      title: 'Landing review',
      markdown: 'Landing review body',
      topicRatings: [{ topicId, rating: 5 }],
    })

    const profileLink = await createProfileLink(user.id, {
      link_type: 'url',
      url: 'https://example.com/profile-link',
      name: 'Profile link',
    })
    profileLinkId = profileLink.id

    referralLinkId = await createTestReferralProgramLink({
      userId: user.id,
      referralProgramId: topicId,
      url: 'https://example.com/referral-link',
      label: 'Referral CTA',
    })
  })
  it('creates, updates, and populates a landing page', async () => {
    const request = createRequest()
    await request.authenticateAs(user)

    const created = await request
      .post('/api/v1/my/landing-pages')
      .send({
        title: 'My Links',
        subtitle: 'Everything in one place',
        slug: 'my-links',
      })
      .expect(201)

    expect(created.body.landing_page.is_default).toBe(true)

    const pageId = created.body.landing_page.id as string

    const saved = await request
      .put(`/api/v1/my/landing-pages/${pageId}/items`)
      .send({
        expected_item_ids: [],
        items: [
          { type: 'profile_link', profile_link_id: profileLinkId },
          {
            type: 'topic_group',
            topic_id: topicId,
            entries: [
              { type: 'review', review_post_id: reviewId },
              { type: 'referral_link', referral_link_id: referralLinkId },
            ],
          },
        ],
      })
      .expect(200)

    expect(saved.body.landing_page.items).toHaveLength(2)
    expect(saved.body.landing_page.items[1].type).toBe('topic_group')

    const updated = await request
      .patch(`/api/v1/my/landing-pages/${pageId}`)
      .send({ title: 'Updated links', slug: 'updated-links' })
      .expect(200)

    expect(updated.body.landing_page.title).toBe('Updated links')
    expect(updated.body.landing_page.slug).toBe('updated-links')
  })

  it('saves the list a fresh editor sees when a stored link is blocked', async () => {
    const owner = await createTestUser()
    const page = await createMyLandingPage(owner.id, { title: 'Resources', slug: 'resources' })
    const hostname = `blocked-${randomUUID()}.example.com`
    await insertTestUrlHostname({ hostname, is_blocked: true })
    const blocked = { type: 'link', label: 'Unavailable', url: `https://${hostname}/page` }
    const { landingPageItemId } = await createTestLandingPageLinkItem(
      page.id,
      blocked.label,
      blocked.url,
    )

    const request = createRequest()
    await request.authenticateAs(owner)
    const path = `/api/v1/my/landing-pages/${page.id}`
    const fresh = await request.get(path).expect(200)
    expect(fresh.body.landing_page.items).toEqual([])

    const current = { type: 'link', label: 'Current', url: 'https://example.com/current' }
    const saved = await request
      .put(`${path}/items`)
      .send({ expected_item_ids: [], items: [current] })
      .expect(200)
    expect(saved.body.landing_page.items).toMatchObject([{ ...current, id: expect.any(String) }])

    // A tab opened before the block still submits the removed item.
    const stale = await request
      .put(`${path}/items`)
      .send({ expected_item_ids: [landingPageItemId], items: [blocked] })
      .expect(409)
    expect(stale.body.code).toBe('LANDING_PAGE_ITEMS_CHANGED')
  })

  it('refuses to republish a removed link from an older editor and accepts a deliberate re-add', async () => {
    const owner = await createTestUser()
    const request = createRequest()
    await request.authenticateAs(owner)
    const created = await request
      .post('/api/v1/my/landing-pages')
      .send({ title: 'Trip', slug: 'trip' })
      .expect(201)
    const path = `/api/v1/my/landing-pages/${created.body.landing_page.id}`
    const flight = { type: 'link', label: 'Old flight', url: 'https://example.com/flight' }
    const hotel = { type: 'link', label: 'New hotel', url: 'https://example.com/hotel' }
    await request
      .put(`${path}/items`)
      .send({ items: [flight] })
      .expect(422)
    const saved = await request
      .put(`${path}/items`)
      .send({ expected_item_ids: [], items: [flight] })
      .expect(200)
    // UUID case does not change the list the owner saw.
    const expected_item_ids = [saved.body.landing_page.items[0].id.toUpperCase()]
    await request.put(`${path}/items`).send({ expected_item_ids, items: [] }).expect(200)
    const stale = await request
      .put(`${path}/items`)
      .send({ expected_item_ids, items: [flight, hotel] })
      .expect(409)
    expect(stale.body.code).toBe('LANDING_PAGE_ITEMS_CHANGED')
    const fresh = await request.get(path).expect(200)
    expect(fresh.body.landing_page.items).toEqual([])
    const restored = await request
      .put(`${path}/items`)
      .send({ expected_item_ids: [], items: [flight] })
      .expect(200)
    expect(restored.body.landing_page.items).toMatchObject([flight])
  })

  it('lists landing pages for the current user without page_info', async () => {
    const request = createRequest()
    await request.authenticateAs(user)

    const created = await request
      .post('/api/v1/my/landing-pages')
      .send({ title: 'Second List', slug: `second-list-${Date.now()}` })
      .expect(201)

    const response = await request.get('/api/v1/my/landing-pages').expect(200)

    expect(Array.isArray(response.body.results)).toBe(true)
    expect(response.body).not.toHaveProperty('page_info')
    expect(
      response.body.results.some(
        (page: { id: string }) => page.id === created.body.landing_page.id,
      ),
    ).toBe(true)
  })

  it('gets, promotes, and deletes landing pages', async () => {
    const request = createRequest()
    await request.authenticateAs(user)
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    const first = await request
      .post('/api/v1/my/landing-pages')
      .send({ title: 'First', slug: `first-${suffix}` })
      .expect(201)
    const second = await request
      .post('/api/v1/my/landing-pages')
      .send({ title: 'Second', slug: `second-${suffix}` })
      .expect(201)
    const firstId = first.body.landing_page.id as string
    const secondId = second.body.landing_page.id as string

    const fetched = await request.get(`/api/v1/my/landing-pages/${firstId}`).expect(200)
    expect(fetched.body.landing_page.id).toBe(firstId)

    const promoted = await request
      .patch(`/api/v1/my/landing-pages/${secondId}`)
      .send({ is_default: true })
      .expect(200)
    expect(promoted.body.landing_page.is_default).toBe(true)

    await request.delete(`/api/v1/my/landing-pages/${firstId}`).expect(204)
    await request.get(`/api/v1/my/landing-pages/${firstId}`).expect(404)
  })

  it('lists candidates for the current user', async () => {
    const request = createRequest()
    await request.authenticateAs(user)

    const response = await request.get('/api/v1/my/landing-pages/candidates').expect(200)

    expect(response.body.candidates.can_create_landing_pages).toBe(true)
    expect(
      response.body.candidates.profile_links.some(
        (link: { id: string }) => link.id === profileLinkId,
      ),
    ).toBe(true)
    expect(
      response.body.candidates.reviews.some((review: { id: string }) => review.id === reviewId),
    ).toBe(true)
    expect(
      response.body.candidates.referral_links.some(
        (link: { id: string }) => link.id === referralLinkId,
      ),
    ).toBe(true)
  })
})
