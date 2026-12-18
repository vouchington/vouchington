import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { describe, expect, it, onTestFinished } from 'vitest'
import { evalConfig, getEvalConfig } from './config.mts'

describe('evaluation configuration', () => {
  it.each([
    [0, 1],
    [1.5, 1],
    [10, 10],
    [11, 1],
  ])('bounds both quotas at %s', (value, expected) => {
    onTestFinished(
      overrideDynamicConfigFieldsForTest(evalConfig, {
        pilots_per_case: value,
        full_runs_per_community: value,
      }),
    )
    expect(getEvalConfig()).toMatchObject({
      pilotsPerCase: expected,
      fullRunsPerCommunity: expected,
    })
  })
  it('ships both eval gates on and switches them independently', () => {
    expect(evalConfig.defaultFields).toMatchObject({
      global_enabled: true,
      max_cases: 100,
      job_retention_days: 7,
      receipt_retention_days: 10,
      decisions_page_size: 8,
      pilot_timeout_seconds: 45,
    })
    onTestFinished(
      overrideDynamicConfigFieldsForTest(evalConfig, {
        global_enabled: false,
      }),
    )
    expect(getEvalConfig()).toMatchObject({ globalEnabled: false, moderatorEnabled: true })
  })

  it.each([
    [1, 1],
    [120, 120],
    [0, 45],
    [1.5, 45],
    [121, 45],
  ])('bounds the pilot deadline for %s seconds', (seconds, expected) => {
    onTestFinished(
      overrideDynamicConfigFieldsForTest(evalConfig, { pilot_timeout_seconds: seconds }),
    )
    expect(getEvalConfig().pilotTimeoutSeconds).toBe(expected)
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

  it.each([
    [7, 1, 7, 1],
    [14, 8, 14, 8],
    [0, 0, 10, 8],
    [8.5, 2.5, 10, 8],
  ])(
    'validates receipt age %s and Decisions page size %s',
    (days, page, receiptRetentionDays, decisionsPageSize) => {
      onTestFinished(
        overrideDynamicConfigFieldsForTest(evalConfig, {
          receipt_retention_days: days,
          decisions_page_size: page,
        }),
      )
      expect(getEvalConfig()).toMatchObject({ receiptRetentionDays, decisionsPageSize })
    },
  )

  it('keeps case admission and history bounded when runtime limits are invalid', () => {
    onTestFinished(
      overrideDynamicConfigFieldsForTest(evalConfig, {
        max_cases: 0,
        runs_per_set: -1,
        expiry_batch_size: 1001,
      }),
    )
    expect(getEvalConfig()).toMatchObject({ maxCases: 100, runsPerSet: 100, expiryBatchSize: 100 })
  })
})
