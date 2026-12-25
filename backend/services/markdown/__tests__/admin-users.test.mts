import { describe, expect, it } from 'vitest'
import { getAdminUserIdsFromEntities, getAdminUserIdsFromPosts } from '../admin-users.mts'
import { createTestUser, insertTestTotpAuthenticator } from '@voucha/test-helpers'
import { addUserRole } from '../../users/roles-permissions.mts'
import { caches } from '@services/entity-cache/caches'
import { deleteUserForTest } from '@voucha/test-helpers/services/users/delete-test-support'
import { settleCacheFills } from '@voucha/test-helpers/settle-cache-fills'

describe('markdown admin user lookup', () => {
  it('ignores fixture-style user ids before querying admin roles', async () => {
    await expect(getAdminUserIdsFromEntities([{ created_by: { id: 'user-1' } }])).resolves.toEqual(
      new Set(),
    )
    await expect(getAdminUserIdsFromPosts([{ created_by_id: 'user-1' }])).resolves.toEqual(
      new Set(),
    )
  })

  it('evicts a cached non-admin when the author becomes an administrator', async () => {
    const author = await createTestUser()
    await insertTestTotpAuthenticator(author.id, 'markdown-grant')
    await expect(
      settleCacheFills(() => getAdminUserIdsFromPosts([{ created_by_id: author.id }])),
    ).resolves.toEqual(new Set())
    expect(await caches.markdown_admin.get(author.id)).toBe(false)

    await addUserRole(author.id, 'administrator')

    await expect(getAdminUserIdsFromEntities([{ created_by: author }])).resolves.toEqual(
      new Set([author.id]),
    )
  })

  it('does not trust soft-deleted admin authors', async () => {
    const admin = await createTestUser({ administrator: true })
    if (!admin) throw new Error('Failed to create admin user')

    await expect(
      settleCacheFills(() => getAdminUserIdsFromEntities([{ created_by: { id: admin.id } }])),
    ).resolves.toEqual(new Set([admin.id]))

    expect(await caches.markdown_admin.get(admin.id)).toBe(true)
    await deleteUserForTest(admin, admin)

    await expect(getAdminUserIdsFromEntities([{ created_by: { id: admin.id } }])).resolves.toEqual(
      new Set(),
    )
    await expect(getAdminUserIdsFromPosts([{ created_by_id: admin.id }])).resolves.toEqual(
      new Set(),
    )
  })
})
