import { describe, expect, it } from 'vitest'
import { assertNoEmDash, readEnUsRows } from './no-em-dash.mts'

describe('checked-in en-US catalog', () => {
  it('has no em-dash in any string', () => {
    expect(() => assertNoEmDash(readEnUsRows())).not.toThrow()
  })
})
