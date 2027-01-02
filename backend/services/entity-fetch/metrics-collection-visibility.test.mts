import { describe, expect, it } from 'vitest'
import { caches } from '@services/entity-cache/caches'
import { updateUserFields } from '@services/users/update-fields'
import { createTestUser, insertEntityRelation, suspendTestUser } from '@voucha/test-helpers'
import { withCapturedTestQueries } from '@voucha/test-helpers/query-capture'
import { primeValkeyCache } from '@voucha/test-helpers/prime-valkey-cache'
import { getUserMetricsByAnyCached } from './metrics.mts'

describe('profile collection visibility', () => {
  it('checks mixed audiences and shares in at most two reads on warm profile metrics', async () => {
    const viewer = await createTestUser()
    const owner = await createTestUser()
    await updateUserFields(owner.id, {
      follows_visibility: 'followers',
      followers_visibility: 'mutual_followers',
      shares_visibility: 'followers',
    })
    await primeValkeyCache(caches.user_metrics, owner.id, () => getUserMetricsByAnyCached(owner.id))
    const read = () => getUserMetricsByAnyCached(owner.id, viewer)
    const { result, queries } = await withCapturedTestQueries(read)
    expect(result?.lists_visible).toMatchObject({
      users_following: false,
      users_followers: false,
      shares: false,
    })
    expect(queries.length).toBeLessThanOrEqual(2)

    await insertEntityRelation('relation__user__follow__user', viewer.id, owner.id)
    expect((await read())?.lists_visible).toMatchObject({
      users_following: true,
      users_followers: false,
      shares: true,
    })
    await insertEntityRelation('relation__user__follow__user', owner.id, viewer.id)
    expect((await read())?.lists_visible).toMatchObject({
      users_following: true,
      users_followers: true,
      shares: true,
    })
    expect((await getUserMetricsByAnyCached(owner.id))?.lists_visible).toMatchObject({
      users_following: false,
      users_followers: false,
      shares: false,
    })

    await insertEntityRelation('relation__user__block__user', owner.id, viewer.id)
    expect((await read())?.lists_visible.shares).toBe(false)
  })

  it('keeps a suspended owner’s public shares hidden from a signed-in viewer', async () => {
    const viewer = await createTestUser()
    const owner = await createTestUser()
    await updateUserFields(owner.id, { shares_visibility: 'everyone' })
    expect((await getUserMetricsByAnyCached(owner.id, viewer))?.lists_visible.shares).toBe(true)
    await suspendTestUser(owner.id)
    expect((await getUserMetricsByAnyCached(owner.id, viewer))?.lists_visible.shares).toBe(false)
  })
})
