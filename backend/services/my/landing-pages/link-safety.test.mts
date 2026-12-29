import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  createTestLandingPageLinkItem,
  createTestUser,
  insertTestUrlHostname,
} from '@voucha/test-helpers'
import { raceLandingPageReplacements } from '@voucha/test-helpers/entities/landing-pages'
import { createMyLandingPage } from './create.mts'
import { getMyLandingPage } from './get.mts'
import { replaceMyLandingPageItems } from './replace-items.mts'

describe('landing page link safety', () => {
  it('allows only one concurrent save of an initially empty page', async () => {
    const user = await createTestUser()
    const page = await createMyLandingPage(user.id, { title: 'Trips', slug: 'trips' })
    const save = (label: string) =>
      replaceMyLandingPageItems(
        user.id,
        page.id,
        [],
        [{ type: 'link', label, url: `https://example.com/${label}` }],
      )
    const results = await raceLandingPageReplacements(
      page.id,
      () => save('Flights'),
      () => save('Hotels'),
    )
    const successes = results.filter(result => result.status === 'fulfilled')
    expect(successes).toHaveLength(1)
    expect(results.find(result => result.status === 'rejected')?.reason).toMatchObject({
      status: 409,
      code: 'LANDING_PAGE_ITEMS_CHANGED',
    })
    expect((await getMyLandingPage(user.id, page.id)).items).toEqual(successes[0]!.value.items)
  })

  it('accepts a fresh editor when a blocked link is absent from its visible list', async () => {
    const user = await createTestUser()
    const page = await createMyLandingPage(user.id, { title: 'Resources', slug: 'resources' })
    const hostname = `blocked-${randomUUID()}.example.com`
    await insertTestUrlHostname({ hostname, is_blocked: true })
    await createTestLandingPageLinkItem(page.id, 'Unavailable', `https://${hostname}/page`)
    expect((await getMyLandingPage(user.id, page.id)).items).toEqual([])

    const saved = await replaceMyLandingPageItems(
      user.id,
      page.id,
      [],
      [{ type: 'link', label: 'Current', url: 'https://example.com/current' }],
    )
    expect(saved.items).toEqual([expect.objectContaining({ label: 'Current' })])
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
