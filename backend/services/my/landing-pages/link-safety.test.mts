import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { createTestUser, insertTestUrlHostname } from '@voucha/test-helpers'
import { createMyLandingPage } from './create.mts'
import { getMyLandingPage } from './get.mts'
import { replaceMyLandingPageItems } from './replace-items.mts'

describe('landing page link safety', () => {
  it('allows only one concurrent save of an initially empty page', async () => {
    const user = await createTestUser()
    const page = await createMyLandingPage(user.id, { title: 'Trips', slug: 'trips' })
    const changes = ['Flights', 'Hotels'].map(label =>
      replaceMyLandingPageItems(
        user.id,
        page.id,
        [],
        [{ type: 'link', label, url: `https://example.com/${label}` }],
      ),
    )
    const results = await Promise.allSettled(changes)
    const successes = results.filter(result => result.status === 'fulfilled')
    expect(successes).toHaveLength(1)
    expect(results.find(result => result.status === 'rejected')?.reason).toMatchObject({
      status: 409,
      code: 'LANDING_PAGE_ITEMS_CHANGED',
    })
    expect((await getMyLandingPage(user.id, page.id)).items).toEqual(successes[0]!.value.items)
  })

  it('rejects a blocked hostname without replacing existing items', async () => {
    const user = await createTestUser()
    const page = await createMyLandingPage(user.id, { title: 'Safe links', slug: 'safe-links' })
    const saved = await replaceMyLandingPageItems(
      user.id,
      page.id,
      [],
      [{ type: 'link', label: 'Existing', url: 'https://example.com/existing' }],
    )
    const hostname = `blocked-${randomUUID()}.example.com`
    await insertTestUrlHostname({ hostname, is_blocked: true })

    await expect(
      replaceMyLandingPageItems(
        user.id,
        page.id,
        saved.items.map(item => item.id),
        [{ type: 'link', label: 'Blocked', url: `https://${hostname}/page` }],
      ),
    ).rejects.toMatchObject({ status: 400, message: expect.stringContaining('blocked') })
    expect((await getMyLandingPage(user.id, page.id)).items).toEqual([
      expect.objectContaining({
        type: 'link',
        label: 'Existing',
        url: 'https://example.com/existing',
      }),
    ])
  })

  it('rejects nonpublic destinations and resolves normalized links', async () => {
    const user = await createTestUser()
    const page = await createMyLandingPage(user.id, {
      title: 'Normalized links',
      slug: 'normalized-links',
    })
    await expect(
      replaceMyLandingPageItems(
        user.id,
        page.id,
        [],
        [{ type: 'link', label: 'Local', url: 'http://127.0.0.1/private' }],
      ),
    ).rejects.toMatchObject({ status: 422 })
    const result = await replaceMyLandingPageItems(
      user.id,
      page.id,
      [],
      [{ type: 'link', label: 'Public', url: 'http://EXAMPLE.COM/normalized' }],
    )
    expect(result.items[0]).toMatchObject({ type: 'link', url: 'https://example.com/normalized' })
  })
})
