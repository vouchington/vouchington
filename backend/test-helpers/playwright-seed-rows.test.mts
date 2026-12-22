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
import { createPlaywrightSeedQuery, seedPlaywrightFixtures } from './playwright-seed-data.mts'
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

describe('seedPlaywrightFixtures', () => {
  it('reseeds a fixture landing page without removing another page sharing its URL', async () => {
    await using transaction = await beginTransaction()
    const query = createPlaywrightSeedQuery(transaction)
    await seedPlaywrightFixtures(transaction)
    const {
      rows: [page],
    } = await query<{ id: string }>(`
      INSERT INTO user_landing_pages (user_id, title, slug)
      VALUES ('00000000-0000-0000-0000-000000000001', 'Independent', 'independent')
      RETURNING id`)
    const urlId = '019c64e6-b510-7000-b000-000000000001'
    await query(
      `
      INSERT INTO user_landing_page_items (landing_page_id, item_type, sort_order, link_label, url_id)
      VALUES ('019c64e6-b550-7000-b000-000000000001', 'link', 2, 'Fixture', $1),
             ($2, 'link', 0, 'Independent', $1)`,
      [urlId, page.id],
    )

    await seedPlaywrightFixtures(transaction)

    const { rows } = await query(
      'SELECT landing_page_id FROM user_landing_page_items WHERE url_id = $1',
      [urlId],
    )
    expect(rows).toEqual([{ landing_page_id: page.id }])
  })
})
