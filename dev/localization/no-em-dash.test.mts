import { describe, expect, it } from 'vitest'
import { assertNoEmDash, readCatalogRows } from './no-em-dash.mts'

describe('checked-in catalogs', () => {
  it('have no em-dash in any en-US, es, fr or pt string', () => {
    expect(() => assertNoEmDash(readCatalogRows())).not.toThrow()
  })
})
