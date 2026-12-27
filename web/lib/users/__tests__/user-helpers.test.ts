import { describe, expect, it } from 'vitest'
import type { Translator } from '@ts-shared/ui-messages'
import { getUserLabel, isProfileOwner } from '../user-helpers'

const t = ((key: string) => key) as Translator

describe('getUserLabel', () => {
  it('prefers display_account.name', () => {
    expect(getUserLabel({ display_account: { name: 'Alice Smith' }, username: 'alice' }, t)).toBe(
      'Alice Smith',
    )
  })

  it.each([
    { username: 'alice' },
    { display_account: null, username: 'alice' },
    { display_account: { name: null }, username: 'alice' },
    { display_account: { name: '' }, username: 'alice' },
  ])('falls back to username when no display name remains: %j', user => {
    expect(getUserLabel(user, t)).toBe('alice')
  })

  it('prefers verified_display_name over username when display_account.name is absent', () => {
    expect(
      getUserLabel(
        {
          id: 'u1',
          display_account: null,
          verified_display_name: 'Alice Verified',
          username: 'alice',
        },
        t,
      ),
    ).toBe('Alice Verified')
  })

  it('does not call an existing account without a username deleted', () => {
    expect(getUserLabel({ id: 'u1', username: null, display_account: null }, t)).toBe(
      'shared.user.unnamedUser',
    )
    expect(
      getUserLabel({ id: 'u1', username: null, verified_display_name: null, is_deleted: false }, t),
    ).toBe('shared.user.unnamedUser')
  })

  it('calls a deleted account deleted even when its id is present', () => {
    expect(
      getUserLabel({ id: 'u1', username: null, verified_display_name: null, is_deleted: true }, t),
    ).toBe('shared.user.deletedUser')
  })

  it.each([
    {},
    { username: null },
    { display_account: { name: '' }, username: '' },
    null,
    undefined,
  ])('uses the deleted label when no account remains: %j', user => {
    expect(getUserLabel(user, t)).toBe('shared.user.deletedUser')
  })
})

describe('isProfileOwner', () => {
  it('returns false when currentUser is null', () => {
    expect(isProfileOwner(null, { id: 'u1', username: 'alice' })).toBe(false)
  })

  it('returns true when IDs match', () => {
    expect(isProfileOwner({ id: 'u1' }, { id: 'u1' })).toBe(true)
  })

  it('returns true when usernames match (case-insensitive)', () => {
    expect(isProfileOwner({ id: 'u2', username: 'Alice' }, { id: 'u1', username: 'alice' })).toBe(
      true,
    )
  })

  it('returns false when IDs differ and no matching username', () => {
    expect(isProfileOwner({ id: 'u2', username: 'bob' }, { id: 'u1', username: 'alice' })).toBe(
      false,
    )
  })

  it('returns false when currentUser has no username and IDs differ', () => {
    expect(isProfileOwner({ id: 'u2' }, { id: 'u1', username: 'alice' })).toBe(false)
  })
})
