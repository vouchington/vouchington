import { describe, expect, it } from 'vitest'
import { isReservedUsername } from './reserved-usernames.mts'

describe('isReservedUsername', () => {
  it.each([
    'admin',
    'Admin',
    'a_d_m_i_n',
    'Voucha-Support',
    'vouchasupport',
    'voucha-ad-min',
    'admin1',
    'admin-01',
    'mods',
    'Admins2',
    'voucha-team',
  ])('reserves %s', username => {
    expect(isReservedUsername(username)).toBe(true)
  })

  it.each(['admin-jane', 'admin-jane-1', 'modern', 'helper', 'rootbeer', 'teammate', 'jane'])(
    'allows %s',
    username => {
      expect(isReservedUsername(username)).toBe(false)
    },
  )
})
