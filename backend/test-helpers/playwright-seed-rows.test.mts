import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  appendTestPlatformRejectionNote,
  beginTransaction,
  createTestUser,
  getTestCurrentPostClearance,
  insertTestPost,
  setTestPostClearanceStatus,
} from '@voucha/test-helpers'
import { seedPlaywrightCleanupAndUsers } from './playwright-seed-cleanup-and-users.mts'
import { seedPlaywrightCoreData } from './playwright-seed-core.mts'
import { createPlaywrightSeedQuery } from './playwright-seed-data.mts'
import { approveSeedPosts } from './playwright-seed-rows.mts'

describe('approveSeedPosts', () => {
  it('copies the inserted decision facts onto a post with prior override facts', async () => {
    const actor = await createTestUser()
    const suffix = randomUUID()
    const postId = await insertTestPost({
      title: `Playwright seed clearance ${suffix}`,
      slug: `playwright-seed-clearance-${suffix}`,
      markdown: 'A seeded post with prior override facts.',
      createdById: actor.id,
      clearanceStatus: 'pending',
    })
    await setTestPostClearanceStatus(postId, 'approved', actor.id)
    await appendTestPlatformRejectionNote(postId, 'Prior staff note')
    expect(await getTestCurrentPostClearance(postId)).toMatchObject({
      clearance_changed_by_id: actor.id,
      clearance_public_reason_code: 'staff_rejected',
      clearance_is_platform_override: true,
    })

    await using transaction = await beginTransaction()
    await approveSeedPosts(transaction, [postId])
    await transaction.commit()
    expect(await getTestCurrentPostClearance(postId)).toMatchObject({
      clearance_changed_by_id: null,
      clearance_public_reason_code: null,
      clearance_is_platform_override: false,
      clearance_status: 'approved',
    })
  })
})

describe('seedPlaywrightCoreData', () => {
  it('reclaims fixture hostnames and removes only landing links to their URLs on reseed', async () => {
    await using transaction = await beginTransaction()
    const query = createPlaywrightSeedQuery(transaction)
    // Clear prior Playwright rows before creating the conflicting hostname.
    await seedPlaywrightCleanupAndUsers(query, 'tests@voucha.ai')
    const existing = await query(
      "INSERT INTO url_hostnames (hostname) VALUES ('example.com') RETURNING id",
    )
    expect(existing.rows[0].id).not.toBe('019c64e6-1000-7000-b000-000000000001')

    await seedPlaywrightCoreData(query, 'tests@voucha.ai')
    const hostname = `independent-${randomUUID()}.example.org`
    const {
      rows: [other],
    } = await query<{ id: string }>(
      `
      WITH host AS (INSERT INTO url_hostnames (hostname) VALUES ($1) RETURNING id)
      INSERT INTO urls (url, hostname_id, pathname, search_params)
      SELECT $2, id, '/', '{}'::jsonb FROM host RETURNING id`,
      [hostname, `https://${hostname}/`],
    )
    const {
      rows: [page],
    } = await query<{ id: string }>(`
      INSERT INTO user_landing_pages (user_id, title, slug)
      VALUES ('00000000-0000-0000-0000-000000000001', 'Independent', 'independent')
      RETURNING id`)
    await query(
      `
      INSERT INTO user_landing_page_items (landing_page_id, item_type, sort_order, link_label, url_id)
      VALUES ($1, 'link', 0, 'Fixture', '019c64e6-2000-7000-8000-000000000001'),
             ($1, 'link', 1, 'Independent', $2)`,
      [page.id, other.id],
    )

    await seedPlaywrightCoreData(query, 'tests@voucha.ai')

    const { rows } = await query(
      'SELECT url_id FROM user_landing_page_items WHERE landing_page_id = $1',
      [page.id],
    )
    expect(rows).toEqual([{ url_id: other.id }])
  })
})
