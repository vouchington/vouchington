import { describe, expect, it } from 'vitest'
import { flagLabelQuery } from './flag-label-query.mts'

describe('flagLabelQuery', () => {
  it('selects report flags and reported-user labels', () => {
    const query = flagLabelQuery([crypto.randomUUID()])
    expect(query.text).toContain('FROM report_integrity_flags f')
    expect(query.text).toContain('target_profile.id = f.reported_user_id')
  })
})
