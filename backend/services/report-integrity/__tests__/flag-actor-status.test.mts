import { describe, expect, it } from 'vitest'
import { createTestUser, insertTestReportIntegrityFlag, softDeleteUser } from '@voucha/test-helpers'
import { getReportIntegrityFlagByIdFromPrimary, getReportIntegrityFlags } from '../get-flags.mts'
import { resolveReportIntegrityFlag } from '../resolve-flag.mts'

describe('report integrity flag resolver deletion status', () => {
  it('returns null when unresolved, false for named and unnamed active resolvers, and true when deleted', async () => {
    const target1 = await createTestUser()
    const target2 = await createTestUser()
    const target3 = await createTestUser()
    const target4 = await createTestUser()
    const namedResolver = await createTestUser({ administrator: true })
    const unnamedResolver = await createTestUser({ noUsername: true, administrator: true })
    const deletedResolver = await createTestUser({ administrator: true })

    const unresolvedId = await insertTestReportIntegrityFlag({ reportedUserId: target1.id })
    const namedId = await insertTestReportIntegrityFlag({ reportedUserId: target2.id })
    const unnamedId = await insertTestReportIntegrityFlag({ reportedUserId: target3.id })
    const deletedId = await insertTestReportIntegrityFlag({ reportedUserId: target4.id })

    const namedResolved = await resolveReportIntegrityFlag(namedId, namedResolver.id, 'dismissed')
    expect(namedResolved).toMatchObject({
      id: namedId,
      resolver_username: namedResolver.username,
      resolver_is_deleted: false,
    })

    const unnamedResolved = await resolveReportIntegrityFlag(
      unnamedId,
      unnamedResolver.id,
      'dismissed',
    )
    expect(unnamedResolved).toMatchObject({
      id: unnamedId,
      resolver_username: null,
      resolver_display_name: null,
      resolver_is_deleted: false,
    })

    await resolveReportIntegrityFlag(deletedId, deletedResolver.id, 'dismissed')
    await softDeleteUser(deletedResolver.id)

    const list = await getReportIntegrityFlags({
      ids: [unresolvedId, namedId, unnamedId, deletedId],
    })
    expect(list.results.find(row => row.id === unresolvedId)).toMatchObject({
      resolved_by_id: null,
      resolver_is_deleted: null,
    })
    expect(list.results.find(row => row.id === namedId)).toMatchObject({
      resolved_by_id: namedResolver.id,
      resolver_username: namedResolver.username,
      resolver_is_deleted: false,
    })
    expect(list.results.find(row => row.id === unnamedId)).toMatchObject({
      resolved_by_id: unnamedResolver.id,
      resolver_username: null,
      resolver_display_name: null,
      resolver_is_deleted: false,
    })
    expect(list.results.find(row => row.id === deletedId)).toMatchObject({
      resolved_by_id: deletedResolver.id,
      resolver_username: null,
      resolver_display_name: null,
      resolver_is_deleted: true,
    })

    expect(await getReportIntegrityFlagByIdFromPrimary(unresolvedId)).toMatchObject({
      resolver_is_deleted: null,
    })
    expect(await getReportIntegrityFlagByIdFromPrimary(unnamedId)).toMatchObject({
      resolver_username: null,
      resolver_is_deleted: false,
    })
    expect(await getReportIntegrityFlagByIdFromPrimary(deletedId)).toMatchObject({
      resolver_username: null,
      resolver_is_deleted: true,
    })
  })
})
