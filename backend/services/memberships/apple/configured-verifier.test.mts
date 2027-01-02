import { afterEach, describe, expect, it, vi } from 'vitest'
import { getConfiguredAppleAppStoreId } from './configured-verifier.mts'

describe('configured Apple verifier', () => {
  afterEach(() => vi.unstubAllEnvs())

  it('omits the numeric app ID in sandbox', () => {
    vi.stubEnv('APPLE_APP_STORE_APP_ID', undefined)
    expect(getConfiguredAppleAppStoreId('test')).toBeUndefined()
  })

  it.each([undefined, '', '0', '-1', 'not-a-number'])(
    'rejects an invalid production app ID: %s',
    rawAppId => {
      vi.stubEnv('APPLE_APP_STORE_APP_ID', rawAppId)
      expect(() => getConfiguredAppleAppStoreId('production')).toThrow(
        'APPLE_APP_STORE_APP_ID must be a positive integer in production',
      )
    },
  )

  it('uses a separate numeric App Store identity for the configured Mac bundle', () => {
    vi.stubEnv('APPLE_MACOS_APP_STORE_APPLICATION_ID', 'ai.voucha.macos')
    vi.stubEnv('APPLE_APP_STORE_APP_ID', '123456789')
    vi.stubEnv('APPLE_MACOS_APP_STORE_APP_ID', undefined)
    expect(() => getConfiguredAppleAppStoreId('production', 'ai.voucha.macos')).toThrow(
      'APPLE_MACOS_APP_STORE_APP_ID',
    )
    vi.stubEnv('APPLE_MACOS_APP_STORE_APP_ID', '987654321')
    expect(getConfiguredAppleAppStoreId('production', 'ai.voucha.macos')).toBe(987654321)
    expect(getConfiguredAppleAppStoreId('production', 'ai.voucha.ios')).toBe(123456789)
  })

  it('returns the configured production app ID', () => {
    vi.stubEnv('APPLE_APP_STORE_APP_ID', '123456789')
    expect(getConfiguredAppleAppStoreId('production')).toBe(123456789)
  })
})
