import { beforeAll, describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { settleCacheFills } from '@voucha/test-helpers/settle-cache-fills'
import { createTestUser, suspendTestUser } from '@voucha/test-helpers'
import { validateApiResponseContract } from '@voucha/test-helpers/api-response-contract'
import { createMyLandingPage, replaceMyLandingPageItems } from '@services/my'
import { createProfileLink } from '@services/my/profile-links'
import { updateProfileMarkdown } from '@services/my/profile'
import type { PrivateUser } from '@services/users/types'

describe('Public landing pages API', () => {
  let user: PrivateUser

  beforeAll(async () => {
    user = await createTestUser()

    const profileLink = await createProfileLink(user.id, {
      link_type: 'url',
      url: 'https://example.com/public',
      name: 'Public link',
    })

    const landingPage = await createMyLandingPage(user.id, {
      title: 'Public links',
      slug: 'public-links',
      subtitle: 'Public subtitle',
    })

    await replaceMyLandingPageItems(
      user.id,
      landingPage.id,
      [],
      [{ type: 'profile_link', profile_link_id: profileLink.id }],
    )
  })
  it('returns the default public landing page by username', async () => {
    const request = createRequest()
    const response = await request.get(`/api/v1/users/${user.username}/landing-page`).expect(200)

    expect(response.body.user.username).toBe(user.username)
    expect(response.body.landing_page.title).toBe('Public links')
    expect(response.body.landing_page.items).toHaveLength(1)
    expect(response.headers['cache-control']).toContain('public')
    expect(
      validateApiResponseContract('GET:/api/v1/users/:username/landing-page', response.body),
    ).toBeNull()
  })

  it('returns a public landing page by slug', async () => {
    const request = createRequest()
    const response = await request
      .get(`/api/v1/users/${user.username}/landing-pages/public-links`)
      .expect(200)

    expect(response.body.user.username).toBe(user.username)
    expect(response.body.landing_page.title).toBe('Public links')
    expect(response.body.landing_page.items).toHaveLength(1)
    expect(response.headers['cache-control']).toBe('public')
    expect(response.headers['cache-tag']).toBe(`user:${user.id}`)
  })

  it("returns the owner's bio as sanitized HTML", async () => {
    const owner = await createTestUser()
    await updateProfileMarkdown(
      owner.id,
      'Hello **world**\n\n- one\n- two\n\n<script>alert(1)</script>',
    )
    await createMyLandingPage(owner.id, { title: 'Bio page', slug: 'bio-page' })

    const response = await createRequest()
      .get(`/api/v1/users/${owner.username}/landing-pages/bio-page`)
      .expect(200)

    expect(response.body.user_bio_html).toContain('<strong>world</strong>')
    expect(response.body.user_bio_html).toContain('<li>one</li>')
    expect(response.body.user_bio_html).not.toContain('<script')
    expect(
      validateApiResponseContract('GET:/api/v1/users/:username/landing-pages/:slug', response.body),
    ).toBeNull()
  })

  it('returns 404 for unknown landing pages', async () => {
    const request = createRequest()
    await request.get(`/api/v1/users/${user.username}/landing-pages/not-real`).expect(404)
  })

  it('reports a page with a public item as search indexable', async () => {
    const response = await createRequest()
      .get(`/api/v1/users/${user.username}/landing-pages/public-links`)
      .expect(200)

    expect(response.body.is_search_indexable).toBe(true)
  })

  it('reports a page without items as not search indexable', async () => {
    const owner = await createTestUser()
    await createMyLandingPage(owner.id, { title: 'Empty page', slug: 'empty-page' })

    const response = await createRequest()
      .get(`/api/v1/users/${owner.username}/landing-pages/empty-page`)
      .expect(200)

    expect(response.body.landing_page.items).toEqual([])
    expect(response.body.is_search_indexable).toBe(false)
  })

  it('reports the page of a suspended owner as not search indexable', async () => {
    const owner = await createTestUser()
    const page = await createMyLandingPage(owner.id, { title: 'Suspended', slug: 'suspended' })
    await replaceMyLandingPageItems(
      owner.id,
      page.id,
      [],
      [{ type: 'link', label: 'Newsletter', url: 'https://example.com/newsletter' }],
    )
    const before = await settleCacheFills(async () =>
      createRequest().get(`/api/v1/users/${owner.username}/landing-page`).expect(200),
    )
    expect(before.body.is_search_indexable).toBe(true)
    await suspendTestUser(owner.id)

    const response = await createRequest()
      .get(`/api/v1/users/${owner.username}/landing-pages/suspended`)
      .expect(200)

    expect(response.body.landing_page.items).toHaveLength(1)
    expect(response.body.is_search_indexable).toBe(false)
  })
})
