import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { describe, expect, it, onTestFinished } from 'vitest'
import { evalConfig, getEvalConfig } from './config.mts'

describe('evaluation configuration', () => {
  it('ships both eval gates off and rolls them out independently', () => {
    expect(evalConfig.defaultFields).toMatchObject({
      admin_enabled: false,
      moderator_enabled: false,
      max_cases: 100,
      job_retention_days: 7,
    })
    onTestFinished(
      overrideDynamicConfigFieldsForTest(evalConfig, {
        admin_enabled: true,
        moderator_enabled: false,
      }),
    )
    expect(getEvalConfig()).toMatchObject({ adminEnabled: true, moderatorEnabled: false })
  })

  it.each([
    [3, 3],
    [0, 7],
    [8, 7],
    [1.5, 7],
  ])('bounds pending job retention for %s days', (days, expected) => {
    onTestFinished(overrideDynamicConfigFieldsForTest(evalConfig, { job_retention_days: days }))
    expect(getEvalConfig().jobRetentionDays).toBe(expected)
  })

  it('keeps case admission and history bounded when runtime limits are invalid', () => {
    onTestFinished(
      overrideDynamicConfigFieldsForTest(evalConfig, { max_cases: 0, runs_per_set: -1 }),
    )
    expect(getEvalConfig()).toMatchObject({ maxCases: 100, runsPerSet: 100 })
  })
})
