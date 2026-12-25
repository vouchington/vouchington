import { renderHook } from '@testing-library/react'
import type { RecaptchaEnterpriseApi } from '@vouchington/script-loader/recaptcha'
import { resetScriptLoaderForTests } from '@vouchington/script-loader/testing'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  clearRuntimePublicConfigForTest,
  setRuntimePublicConfigForTest,
} from '@/test-helpers/runtime-public-config'
import { useRecaptchaToken } from '@/hooks/use-recaptcha-token'

// The web Vitest setup mocks this hook globally; restore the real implementation here.
vi.mock(import('@/hooks/use-recaptcha-token'), async importActual => importActual())

describe('useRecaptchaToken', () => {
  const execute = vi.fn<RecaptchaEnterpriseApi['execute']>()

  beforeEach(() => {
    execute.mockReset().mockResolvedValue('minted-token')
    window.grecaptcha = { enterprise: { ready: callback => callback(), execute } }
  })

  afterEach(() => {
    delete window.grecaptcha
    for (const script of document.querySelectorAll('script')) script.remove()
    resetScriptLoaderForTests()
    clearRuntimePublicConfigForTest()
  })

  it('asks for a token with the configured site key', async () => {
    setRuntimePublicConfigForTest({ recaptchaSiteKey: 'test-site-key' })
    const { result } = renderHook(() => useRecaptchaToken())

    await expect(result.current.execute('create_comment')).resolves.toBe('minted-token')
    expect(execute).toHaveBeenCalledWith('test-site-key', { action: 'create_comment' })
    expect(document.querySelector('script')?.src).toContain('render=test-site-key')
  })

  it('resolves null and loads no script when the site key is unset', async () => {
    setRuntimePublicConfigForTest({})
    const { result } = renderHook(() => useRecaptchaToken())

    await expect(result.current.execute('create_post')).resolves.toBeNull()
    expect(execute).not.toHaveBeenCalled()
    expect(document.querySelector('script')).toBeNull()
  })
})
