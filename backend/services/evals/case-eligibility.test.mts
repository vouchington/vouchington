import { describe, expect, it } from 'vitest'
import { EVAL_SET_CASE_COUNTS_SQL } from './case-eligibility.mts'
import { evalLimits } from './config.mts'

describe('eval set case counts', () => {
  it('reads as many cases as the largest case cap allows', () => {
    expect(EVAL_SET_CASE_COUNTS_SQL).toContain(`LIMIT ${evalLimits.max_cases.maxValue})`)
  })
})
