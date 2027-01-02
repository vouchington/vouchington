import { afterEach, describe, expect, it, vi } from 'vitest'
import { sentryCaptureExceptionMock } from '@voucha/test-helpers/vitest.setup.sentry-mock'
import { logger } from '@ts-shared/utils/logger'
import {
  isTurnstileAlwaysApprove,
  logTurnstileAlwaysApproveSkip,
  turnstileConfig,
} from './config.mts'
import {
  deleteDynamicConfigFieldsForTest,
  overrideDynamicConfigFieldsForTest,
  overrideUncheckedDynamicConfigFieldsForTest,
} from '@voucha/test-helpers/dynamic-config'

describe('turnstile-config', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    deleteDynamicConfigFieldsForTest(turnstileConfig, Object.keys(turnstileConfig.fieldTypes))
  })

  it('defaults to approval on staging after a flush', () => {
    expect(isTurnstileAlwaysApprove({ ENVIRONMENT: 'staging' })).toBe(true)
    expect(isTurnstileAlwaysApprove({ ENVIRONMENT: 'production' })).toBe(false)
  })

  it('logs the staging always-approve skip once', () => {
    vi.stubEnv('NODE_ENV', 'production')
    const info = vi.spyOn(logger, 'info').mockImplementation(() => {})

    logTurnstileAlwaysApproveSkip()
    logTurnstileAlwaysApproveSkip()

    expect(info.mock.calls).toEqual([
      [
        'Turnstile always-approve skip is active',
        { namespace: 'turnstile-config', environment: 'staging' },
      ],
    ])
    info.mockRestore()
  })

  it('honors boolean true only on staging', () => {
    overrideDynamicConfigFieldsForTest(turnstileConfig, { always_approve: true })
    expect(isTurnstileAlwaysApprove({ ENVIRONMENT: 'staging' })).toBe(true)
    expect(isTurnstileAlwaysApprove({ ENVIRONMENT: 'production' })).toBe(false)
    expect(isTurnstileAlwaysApprove({ ENVIRONMENT: 'development' })).toBe(false)
  })

  it('rejects false and non-boolean overrides and restores the default on deletion', () => {
    expect(isTurnstileAlwaysApprove({ ENVIRONMENT: 'staging' }, { always_approve: false })).toBe(
      false,
    )
    expect(
      isTurnstileAlwaysApprove(
        { ENVIRONMENT: 'staging' },
        {
          always_approve: 'true' as unknown as boolean,
        },
      ),
    ).toBe(false)
    deleteDynamicConfigFieldsForTest(turnstileConfig, ['always_approve'])
    expect(isTurnstileAlwaysApprove({ ENVIRONMENT: 'staging' })).toBe(true)
  })

  it('rejects an invalid stored field and reports it', () => {
    overrideUncheckedDynamicConfigFieldsForTest(turnstileConfig, { always_approve: 'TRUE' })
    expect(isTurnstileAlwaysApprove({ ENVIRONMENT: 'staging' })).toBe(false)
    expect(sentryCaptureExceptionMock).toHaveBeenCalledOnce()
    expect(sentryCaptureExceptionMock.mock.calls[0]?.[0]).toMatchObject({
      message: 'Invalid turnstile config field always_approve: "TRUE"',
    })
  })
})
