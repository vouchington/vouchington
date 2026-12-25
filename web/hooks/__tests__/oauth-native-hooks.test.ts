import { renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AppleIdAuthApi } from '@vouchington/script-loader/apple-sign-in'
import type { FacebookApi } from '@vouchington/script-loader/facebook-sign-in'
import type { GoogleIdApi } from '@vouchington/script-loader/google-sign-in'
import {
  clearRuntimePublicConfigForTest,
  setRuntimePublicConfigForTest,
} from '@/test-helpers/runtime-public-config'
import { useAppleAuth } from '../use-apple-auth'
import { useFacebookSDK } from '../use-facebook-sdk'
import { useGoogleAuth } from '../use-google-auth'

describe('native sign-in configuration', () => {
  afterEach(() => {
    delete window.AppleID
    delete window.FB
    delete window.google
    clearRuntimePublicConfigForTest()
  })

  it('signs in to Apple with the configured client ID and our callback route', async () => {
    const init = vi.fn<AppleIdAuthApi['init']>()
    const signIn = vi
      .fn<AppleIdAuthApi['signIn']>()
      .mockResolvedValue({ authorization: { id_token: 'apple-id-token', code: 'apple-code' } })
    window.AppleID = { auth: { init, signIn } }
    setRuntimePublicConfigForTest({ appleClientId: 'apple-client-id' })
    const { result } = renderHook(() => useAppleAuth())

    await expect(result.current.login()).resolves.toMatchObject({ token: 'apple-id-token' })

    expect(init).toHaveBeenCalledWith(
      expect.objectContaining({
        clientId: 'apple-client-id',
        redirectURI: `${window.location.origin}/auth/callback/apple`,
      }),
    )
  })

  it('signs in to Google with the configured client ID', async () => {
    const initialize = vi.fn<GoogleIdApi['initialize']>(config =>
      config.callback({ credential: 'google-credential' }),
    )
    window.google = {
      accounts: {
        id: { initialize, prompt: vi.fn<GoogleIdApi['prompt']>(), cancel: vi.fn<() => void>() },
      },
    }
    setRuntimePublicConfigForTest({ googleClientId: 'google-client-id' })
    const { result } = renderHook(() => useGoogleAuth())

    await expect(result.current.login()).resolves.toBe('google-credential')

    expect(initialize).toHaveBeenCalledWith(
      expect.objectContaining({ client_id: 'google-client-id' }),
    )
  })

  it('signs in to Facebook with the configured app ID and our Graph API version', async () => {
    const init = vi.fn<FacebookApi['init']>()
    const login = vi.fn<FacebookApi['login']>(callback =>
      callback({ status: 'connected', authResponse: { accessToken: 'facebook-token' } }),
    )
    window.FB = { init, login }
    setRuntimePublicConfigForTest({ facebookAppId: 'facebook-app-id' })
    const { result } = renderHook(() => useFacebookSDK())

    await expect(result.current.login()).resolves.toBe('facebook-token')

    expect(init).toHaveBeenCalledWith(
      expect.objectContaining({ appId: 'facebook-app-id', version: 'v25.0' }),
    )
    expect(login).toHaveBeenCalledWith(expect.any(Function), { scope: 'email' })
  })

  it('hides the providers when no client ID is configured', () => {
    setRuntimePublicConfigForTest({})

    expect(renderHook(() => useAppleAuth()).result.current.isAvailable).toBe(false)
    expect(renderHook(() => useFacebookSDK()).result.current.isAvailable).toBe(false)
    expect(renderHook(() => useGoogleAuth()).result.current.isAvailable).toBe(false)
  })
})
