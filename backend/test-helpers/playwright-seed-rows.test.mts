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
import { cleanupPlaywrightUrls } from './playwright-seed-cleanup-and-users.mts'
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

describe('cleanupPlaywrightUrls', () => {
  it('deletes only the selected hostname, URL and landing link', async () => {
    const user = await createTestUser()
    await using query = await beginTransaction()
    const {
      rows: [page],
    } = await query<{ id: string }>(
      `/* testCleanupPlaywrightUrls */
      INSERT INTO user_landing_pages (user_id, title, slug)
      VALUES ($1, 'Links', 'links') RETURNING id`,
      [user.id],
    )
    async function addLink(hostname: string, position: number) {
      const {
        rows: [item],
      } = await query<{ id: string; url_id: string }>(
        `/* testCleanupPlaywrightUrls */
        WITH host AS (
          INSERT INTO url_hostnames (hostname) VALUES ($1) RETURNING id
        ), link AS (
          INSERT INTO urls (url, hostname_id, pathname, search_params)
          SELECT $2, id, '/', '{}'::jsonb FROM host RETURNING id
        )
        INSERT INTO user_landing_page_items (landing_page_id, item_type, sort_order, link_label, url_id)
        SELECT $3, 'link', $4, 'Link', id FROM link RETURNING id, url_id`,
        [hostname, `https://${hostname}/`, page.id, position],
      )
      return item
    }
    const hostname = `fixture-${randomUUID()}.example.org`
    const fixture = await addLink(hostname, 0)
    const other = await addLink(`independent-${randomUUID()}.example.org`, 1)

    await cleanupPlaywrightUrls(query, [hostname])

    const hosts = await query(
      '/* testCleanupPlaywrightUrls */ SELECT id FROM url_hostnames WHERE hostname = $1',
      [hostname],
    )
    const urls = await query('/* testCleanupPlaywrightUrls */ SELECT id FROM urls WHERE id = $1', [
      fixture.url_id,
    ])
    const items = await query(
      '/* testCleanupPlaywrightUrls */ SELECT id, url_id FROM user_landing_page_items WHERE landing_page_id = $1',
      [page.id],
    )
    expect(hosts.rows).toEqual([])
    expect(urls.rows).toEqual([])
    expect(items.rows).toEqual([other])
  })
})
