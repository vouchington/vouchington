import { captureException } from '@sentry/nextjs'
import { toast } from 'sonner'
import { ApiError } from '@vouchington/api-client'
import { createTranslator } from '@ts-shared/ui-messages'
import { enMessages } from '@ts-shared/test-helpers/locale-catalogs.mts'
import { setErrorTranslator } from '@/lib/api/error-translator'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { UnsubscribeForm } from './unsubscribe-form'

const { mockUnsubscribeEmailToken } = vi.hoisted(() => ({
  mockUnsubscribeEmailToken: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/api/client/my'), () => ({
  unsubscribeEmailToken: mockUnsubscribeEmailToken,
}))

vi.mock(import('sonner'), () => ({
  toast: Object.assign(vi.fn<typeof toast>(), {
    error: vi.fn<typeof toast.error>(),
    success: vi.fn<typeof toast.success>(),
  }) as typeof toast,
}))
vi.mock(import('@sentry/nextjs'), () => ({
  captureException: vi.fn<typeof captureException>(),
}))

async function submitFailure(error: Error) {
  mockUnsubscribeEmailToken.mockRejectedValueOnce(error)
  render(
    <UnsubscribeForm
      token='signed-token'
      category='community_digest'
    />,
  )
  fireEvent.click(screen.getByRole('button', { name: 'Unsubscribe' }))
  await waitFor(() => expect(screen.getByRole('button', { name: 'Unsubscribe' })).toBeEnabled())
}

describe('UnsubscribeForm', () => {
  beforeEach(() => {
    setErrorTranslator(createTranslator('en', enMessages))
  })

  afterEach(() => {
    setErrorTranslator(null)
    vi.clearAllMocks()
  })

  it('submits once and renders loading and completed states', async () => {
    let resolveRequest!: () => void
    mockUnsubscribeEmailToken.mockReturnValueOnce(
      new Promise(resolve => {
        resolveRequest = () => resolve({ ok: true })
      }),
    )
    render(
      <UnsubscribeForm
        token='signed-token'
        category='community_digest'
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Unsubscribe' }))
    expect(screen.getByRole('button', { name: 'Unsubscribing' })).toBeDisabled()

    await act(async () => resolveRequest())

    expect(screen.getByRole('button', { name: 'Unsubscribed' })).toBeDisabled()
    expect(screen.getByRole('status')).toHaveTextContent(
      'You’ve stopped community digests and moderation summaries.',
    )
    expect(mockUnsubscribeEmailToken).toHaveBeenCalledWith('signed-token')
    expect(toast.success).toHaveBeenCalledWith('Unsubscribed')
  })

  it('shows the retry interval on a rate limited submit', async () => {
    await submitFailure(
      new ApiError('Limit', 429, { message: 'signed-token', code: 'LIMIT', retry_after: 30 }),
    )
    expect(toast.error).toHaveBeenCalledWith(
      'Too many requests. Please wait 30 seconds and try again.',
    )
    expect(captureException).not.toHaveBeenCalled()
  })

  it('keeps expected client failures out of reports and shows the form translation', async () => {
    await submitFailure(new ApiError('Invalid', 400, { message: 'Invalid signed-token' }))
    expect(captureException).not.toHaveBeenCalled()
    expect(toast.error).toHaveBeenCalledWith('Failed to unsubscribe')
  })

  it('reports only safe details for an unexpected failure', async () => {
    const url = 'https://example.test/email/unsubscribe?token=signed-token'
    const error = new ApiError(url, 503, {
      message: url,
      request_id: url,
      code: 'busy',
      retry_after: 10,
      detail: url,
    })
    error.cause = url
    await submitFailure(error)
    expect(captureException).toHaveBeenCalledOnce()
    const report = vi.mocked(captureException).mock.calls[0]
    const reported = report?.[0]
    expect(reported).toBeInstanceOf(ApiError)
    expect(reported).toMatchObject({ message: 'Email unsubscribe request failed', status: 503 })
    expect(reported).not.toHaveProperty('cause')
    expect((reported as ApiError).data).toStrictEqual({ code: 'busy', retry_after: 10 })
    expect((reported as Error).stack).not.toContain('signed-token')
    expect(JSON.stringify(report)).not.toContain('signed-token')
    expect(toast.error).toHaveBeenCalledWith('Failed to unsubscribe')
  })

  it('reports network failures without the token', async () => {
    await submitFailure(new Error('failed request with signed-token'))
    expect(captureException).toHaveBeenCalledOnce()
    expect(JSON.stringify(vi.mocked(captureException).mock.calls)).not.toContain('signed-token')
  })

  it('explains when the unsubscribe token is missing', () => {
    render(
      <UnsubscribeForm
        token=''
        category={null}
      />,
    )

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Invalid or missing unsubscribe token. Check the link in your email.',
    )
    expect(screen.getByRole('button', { name: 'Unsubscribe' })).toBeDisabled()
  })
})
