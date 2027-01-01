import { describe, expect, it } from 'vitest'
import { addVerifiedEmailForUser, beginTransaction, createTestUser } from '@voucha/test-helpers'
import { clearPrimaryEmailForUser } from '../../test-helpers/entities/email-addresses-clear.mts'
import {
  getPrimaryEmailAddress,
  listEmailAddressesPage,
  setPrimaryEmailAddress,
} from './email-addresses.mts'

describe('setPrimaryEmailAddress', () => {
  it('promotes an email when no primary is currently set', async () => {
    const user = await createTestUser()
    const email = `no-primary-${user.id}@example.test`
    await addVerifiedEmailForUser(user.id, email)
    await clearPrimaryEmailForUser(user.id)

    await setPrimaryEmailAddress(user.id, email)

    expect(await getPrimaryEmailAddress(user.id)).toBe(email)
    const { results } = await listEmailAddressesPage(user.id, { limit: 10 })
    expect(results.filter(row => row.is_primary).map(row => row.email_address)).toEqual([email])
  })

  it('clears the previous primary when promoting another email', async () => {
    const user = await createTestUser()
    const second = `second-primary-${user.id}@example.test`
    await addVerifiedEmailForUser(user.id, second)

    await setPrimaryEmailAddress(user.id, second)

    expect(await getPrimaryEmailAddress(user.id)).toBe(second)
    const { results } = await listEmailAddressesPage(user.id, { limit: 10 })
    expect(results.filter(row => row.is_primary).map(row => row.email_address)).toEqual([second])
  })

  it('keeps the target as primary when it is already the current primary', async () => {
    const user = await createTestUser()
    const current = await getPrimaryEmailAddress(user.id)
    expect(current).toBeTruthy()

    await setPrimaryEmailAddress(user.id, current!)

    expect(await getPrimaryEmailAddress(user.id)).toBe(current)
    const { results } = await listEmailAddressesPage(user.id, { limit: 10 })
    expect(results.filter(row => row.is_primary).map(row => row.email_address)).toEqual([current])
  })

  it('throws 404 and keeps the current primary when the target email does not exist', async () => {
    const user = await createTestUser()
    const current = await getPrimaryEmailAddress(user.id)

    await expect(
      setPrimaryEmailAddress(user.id, `missing-${user.id}@example.test`),
    ).rejects.toMatchObject({ status: 404 })
    expect(await getPrimaryEmailAddress(user.id)).toBe(current)
  })

  it('leaves the current primary intact when a missing address throws 404 inside a committed caller transaction', async () => {
    const user = await createTestUser()
    const current = await getPrimaryEmailAddress(user.id)

    await using query = await beginTransaction()
    await expect(
      setPrimaryEmailAddress(user.id, `missing-tx-${user.id}@example.test`, { query }),
    ).rejects.toMatchObject({ status: 404 })
    await query.commit()

    expect(await getPrimaryEmailAddress(user.id)).toBe(current)
    const { results } = await listEmailAddressesPage(user.id, { limit: 10 })
    expect(results.filter(row => row.is_primary).map(row => row.email_address)).toEqual([current])
  })
})
