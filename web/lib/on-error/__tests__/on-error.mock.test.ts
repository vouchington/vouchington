import * as Sentry from '@sentry/nextjs'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@vouchington/api-client'
import { createTranslator } from '@ts-shared/ui-messages'
import { enMessages } from '@ts-shared/test-helpers/locale-catalogs.mts'
import { setErrorTranslator } from '@/lib/api/error-translator'
import onError from '../on-error'

type SonnerModule = typeof import('sonner')
type SentryModule = typeof import('@sentry/nextjs')

vi.mock(import('sonner'), () => {
  const toastMock = Object.assign(vi.fn<SonnerModule['toast']>(), {
    error: vi.fn<SonnerModule['toast']['error']>(),
    success: vi.fn<SonnerModule['toast']['success']>(),
  }) as SonnerModule['toast']
  return { toast: toastMock }
})

vi.mock(import('@sentry/nextjs'), () => ({
  captureException: vi.fn<SentryModule['captureException']>(),
}))

const mockedToast = vi.mocked(toast)
const mockedCapture = vi.mocked(Sentry.captureException)

describe('onError', () => {
  beforeEach(() => {
    setErrorTranslator(createTranslator('en', enMessages))
  })
  afterEach(() => {
    setErrorTranslator(null)
    vi.clearAllMocks()
  })

  it('toasts the ApiError message and skips Sentry for 4xx', () => {
    const err = new ApiError('Validation failed', 400)
    const msg = onError(err, { fallback: 'Failed to save' })
    expect(msg).toBe('Validation failed')
    expect(mockedToast.error).toHaveBeenCalledWith('Validation failed')
    expect(mockedCapture).not.toHaveBeenCalled()
  })

  it('preserves server text for another 409 code even if the message matches', () => {
    const err = new ApiError('Conflicting post change; please retry.', 409, {
      code: 'IMAGE_PLACEMENT_LIMIT_REACHED',
    })
    onError(err, { fallback: 'Failed to save' })
    expect(mockedToast.error).toHaveBeenCalledWith('Conflicting post change; please retry.')
  })

  it('keeps the server text of a signed-out error when no translator is set', () => {
    setErrorTranslator(null)
    const err = new ApiError('Unauthorized', 401, { code: 'AUTH_REQUIRED' })

    expect(onError(err, { fallback: 'Failed to save', display: 'inline' })).toBe('Unauthorized')
    expect(mockedToast.error).not.toHaveBeenCalled()
  })

  it('uses a localized override for a matching API error code without changing expected-error handling', () => {
    const err = new ApiError('redirect_uris contains an invalid URI', 422, {
      code: 'invalid_redirect_uri',
    })

    expect(
      onError(err, {
        fallback: 'Failed to save',
        displayMessageByCode: { invalid_redirect_uri: 'Enter a valid redirect URI.' },
      }),
    ).toBe('Enter a valid redirect URI.')
    expect(mockedToast.error).toHaveBeenCalledWith('Enter a valid redirect URI.')
    expect(mockedCapture).not.toHaveBeenCalled()
  })

  it('toasts the fallback and reports the original 5xx error to Sentry', () => {
    const err = new ApiError('Boom', 500, { error: 'Internal Server Error' })
    const message = onError(err, { fallback: 'Failed', tags: { form: 'post' }, extra: { id: '1' } })
    expect(message).toBe('Failed')
    expect(mockedToast.error).toHaveBeenCalledWith('Failed')
    expect(mockedCapture).toHaveBeenCalledTimes(1)
    expect(mockedCapture).toHaveBeenCalledWith(err, {
      tags: { form: 'post' },
      extra: { id: '1' },
    })
  })

  it('uses rate-limit message for 429 and does not capture', () => {
    const err = new ApiError('Too many', 429, { retry_after: 30 })
    onError(err, { fallback: 'Failed' })
    expect(mockedToast.error).toHaveBeenCalledWith(
      'Too many requests. Please wait 30 seconds and try again.',
    )
    expect(mockedCapture).not.toHaveBeenCalled()
  })

  it('shows the server message for an unknown code instead of the fallback', () => {
    const err = new ApiError('Owners cannot leave a community.', 422, {
      code: 'OWNER_CANNOT_LEAVE',
    })
    expect(onError(err, { fallback: 'Failed to leave community. Please try again.' })).toBe(
      'Owners cannot leave a community.',
    )
    expect(mockedToast.error).toHaveBeenCalledWith('Owners cannot leave a community.')
  })

  it('keeps the coded 429 message and adds the wait when the server sends one', () => {
    const quota = new ApiError('Contribution limit exceeded. Please try again later.', 429, {
      code: 'CONTRIBUTION_QUOTA_EXCEEDED',
      retry_after_seconds: 60,
    })
    expect(onError(quota, { fallback: 'Failed' })).toBe(
      'Contribution limit exceeded. Please try again later. Please wait 60 seconds and try again.',
    )
  })

  it('shows the fallback for a network error', () => {
    expect(onError(new TypeError('Failed to fetch'), { fallback: 'Unable to connect.' })).toBe(
      'Unable to connect.',
    )
    expect(mockedToast.error).toHaveBeenCalledWith('Unable to connect.')
  })

  it('uses fallback for non-ApiError and captures to Sentry', () => {
    const err = new Error('network down')
    onError(err, { fallback: 'Failed to load' })
    expect(mockedToast.error).toHaveBeenCalledWith('Failed to load')
    expect(mockedCapture).toHaveBeenCalledWith(err, {})
  })

  it('normalizes non-Error values into Error before capture', () => {
    onError(null, { fallback: 'Something went wrong' })
    expect(mockedToast.error).toHaveBeenCalledWith('Something went wrong')
    const [captured, hint] = mockedCapture.mock.calls[0]!
    expect(captured).toBeInstanceOf(Error)
    // oxlint-disable-next-line no-mistakes/test-no-error-message-matching -- fallback is the synthesized Sentry Error title contract for non-Error input
    expect((captured as Error).message).toBe('Something went wrong')
    expect(hint).toEqual({ extra: { originalValue: null } })
  })

  it('preserves caller extras when normalizing non-Error values', () => {
    onError('a plain string', { fallback: 'Unknown failure', extra: { source: 'feature-x' } })
    const [captured, hint] = mockedCapture.mock.calls[0]!
    expect(captured).toBeInstanceOf(Error)
    // oxlint-disable-next-line no-mistakes/test-no-error-message-matching -- fallback is the synthesized Sentry Error title contract for non-Error input
    expect((captured as Error).message).toBe('Unknown failure')
    expect(hint).toEqual({ extra: { source: 'feature-x', originalValue: 'a plain string' } })
  })

  it('omits tags/extra when not provided', () => {
    const err = new Error('boom')
    onError(err, { fallback: 'Failed' })
    expect(mockedCapture).toHaveBeenCalledWith(err, {})
  })

  it('honors skipSentry to suppress capture even for unexpected errors', () => {
    const err = new Error('Validation: hostname required')
    onError(err, { fallback: 'Hostname is required', skipSentry: true })
    expect(mockedToast.error).toHaveBeenCalledWith('Hostname is required')
    expect(mockedCapture).not.toHaveBeenCalled()
  })
})
