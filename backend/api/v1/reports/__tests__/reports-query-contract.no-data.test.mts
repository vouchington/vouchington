import { describe, expect, it } from 'vitest'
import { RuntimeRequestValidatorRegistry } from '@services/runtime-request-validation'
import { parseReportListFilters } from '../../../report-pagination-helpers.mts'

describe('GET /api/v1/reports query filters and contract', () => {
  it('parses status=all while keeping pending as the default', () => {
    expect(parseReportListFilters({ status: 'all' }, false)).toEqual({
      status: 'all',
      sort: 'created_at_desc',
    })
    expect(parseReportListFilters({}, false)).toEqual({
      status: 'pending',
      sort: 'created_at_desc',
    })
    expect(parseReportListFilters({ status: 'unknown' }, false)).toEqual({
      status: 'pending',
      sort: 'created_at_desc',
    })
  })

  it('accepts status=all and mine=true in the runtime request contract', () => {
    expect(
      RuntimeRequestValidatorRegistry.shared.validate('GET:/api/v1/reports', 'query', {
        limit: 50,
        mine: true,
        status: 'all',
        sort: 'created_at_desc',
      }),
    ).toBeNull()
  })
})
