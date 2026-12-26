import { describe, expect, it } from 'vitest'
import { isReservedUsername } from './reserved-usernames.mts'

describe('isReservedUsername', () => {
  it.each(['admin', 'Admin', 'ad-min', 'a_d_m_i_n', 'voucha-support', 'Official_Vouchington'])(
    'reserves %s',
    username => {
      expect(isReservedUsername(username)).toBe(true)
    },
  )

  it.each(['admin-jane', 'modern', 'helper', 'rootbeer', 'jane'])('allows %s', username => {
    expect(isReservedUsername(username)).toBe(false)
  })
})
