import { askedBeforeLeaving, renderWithSiteLink } from '@/test-helpers/unsaved-changes'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@vouchington/api-client'
import { createLinkPost } from '@/lib/api/client/post-mutations'
import { SubmitLinkForm } from '../submit-link-form'

const mockPush = vi.fn<VitestLooseMock>()
const mockTurnstileReset = vi.fn<VitestLooseMock>()
const mockOpenEmailVerificationRecovery = vi.fn<VitestLooseMock>()

vi.mock(
  import('next/navigation'),
  () =>
    ({
      useRouter: () => ({ push: mockPush }),
    }) as unknown as typeof import('next/navigation'),
)

vi.mock(
  import('@/hooks/use-turnstile-token'),
  () =>
    ({
      useTurnstileToken: () => ({
        token: 'test-token',
        reset: mockTurnstileReset,
        alwaysApprove: false,
      }),
    }) as unknown as typeof import('@/hooks/use-turnstile-token'),
)

vi.mock(import('@/components/shared/turnstile-field'), () => ({
  TurnstileField: () => <div data-testid='turnstile-field' />,
}))

vi.mock(import('@/lib/api/client/post-mutations'), () => ({
  createLinkPost: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/email-verification-recovery-context'), async importOriginal => ({
  ...(await importOriginal()),
  useEmailVerificationRecovery: () => ({
    openEmailVerificationRecovery: mockOpenEmailVerificationRecovery,
  }),
}))

const mockCreateLinkPost = vi.mocked(createLinkPost)

describe('SubmitLinkForm', () => {
  beforeEach(() => {
    mockPush.mockReset()
    mockTurnstileReset.mockReset()
    mockCreateLinkPost.mockReset()
    mockOpenEmailVerificationRecovery.mockReset()
  })

  it('submits url and calls createLinkPost then router.push on success', async () => {
    mockCreateLinkPost.mockResolvedValue({
      post: { id: 'post-1', post_type: 'link', slug: 'my-link' },
    } as never)
    render(<SubmitLinkForm />)
    fireEvent.change(screen.getByRole('textbox', { name: /url/i }), {
      target: { value: 'https://example.com/article' },
    })
    fireEvent.submit(document.querySelector('[data-pw="submit-link-form"]')!)
    await waitFor(() => {
      expect(mockCreateLinkPost).toHaveBeenCalledWith({
        url: 'https://example.com/article',
        cf_turnstile_response: 'test-token',
      })
      expect(mockPush).toHaveBeenCalledWith('/link/my-link')
    })
    // The new page is still loading: a second submit must not post the link again.
    fireEvent.submit(document.querySelector('[data-pw="submit-link-form"]')!)
    expect(screen.getByRole('button', { name: 'Submitting…' })).toBeDisabled()
    expect(mockCreateLinkPost).toHaveBeenCalledTimes(1)
  })

  it('announces a submission error to assistive technology', async () => {
    mockCreateLinkPost.mockRejectedValue(new Error('Server error'))
    render(<SubmitLinkForm />)
    expect(screen.queryByRole('alert')).toBeNull()
    fireEvent.change(screen.getByRole('textbox', { name: /url/i }), {
      target: { value: 'https://example.com/article' },
    })
    fireEvent.submit(document.querySelector('[data-pw="submit-link-form"]')!)
    await waitFor(() => {
      const alert = screen.getByRole('alert')
      expect(alert).toHaveAttribute('data-pw', 'submit-link-error')
      expect(alert).toHaveTextContent('Failed to submit link. Please try again.')
    })
    expect(mockTurnstileReset).toHaveBeenCalled()
  })

  it('button is disabled when url is empty', () => {
    render(<SubmitLinkForm />)
    const btn = document.querySelector('[data-pw="submit-link-button"]') as HTMLButtonElement
    expect(btn.disabled).toBe(true)
  })

  it('opens email recovery and preserves the form for manual retry', async () => {
    mockCreateLinkPost.mockRejectedValue(
      Object.assign(new Error('Verify an email address'), {
        code: 'EMAIL_VERIFICATION_REQUIRED',
      }),
    )
    render(<SubmitLinkForm />)
    const urlInput = screen.getByRole('textbox', { name: /url/i })
    fireEvent.change(urlInput, { target: { value: 'https://example.com/article' } })
    fireEvent.submit(document.querySelector('[data-pw="submit-link-form"]')!)

    await waitFor(() => expect(mockOpenEmailVerificationRecovery).toHaveBeenCalledOnce())
    expect(urlInput).toHaveValue('https://example.com/article')
    expect(mockPush).not.toHaveBeenCalled()
    expect(mockTurnstileReset).toHaveBeenCalled()
  })

  it('shows inline retry time and /plans link on 429 quota error when can_upgrade is true', async () => {
    mockCreateLinkPost.mockRejectedValueOnce(
      new ApiError('Contribution limit exceeded. Please try again later.', 429, {
        code: 'CONTRIBUTION_QUOTA_EXCEEDED',
        retry_after_seconds: 1_723,
        can_upgrade: true,
      }),
    )
    render(<SubmitLinkForm />)
    fireEvent.change(screen.getByRole('textbox', { name: /url/i }), {
      target: { value: 'https://example.com/article' },
    })
    fireEvent.submit(document.querySelector('[data-pw="submit-link-form"]')!)

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(
      'You have reached the posting limit. You can try again in 29 minutes.',
    )
    expect(screen.getByRole('link', { name: 'View plans' })).toHaveAttribute('href', '/plans')
    expect(mockTurnstileReset).toHaveBeenCalled()
  })

  it('omits /plans link on 429 quota error when can_upgrade is false', async () => {
    mockCreateLinkPost.mockRejectedValueOnce(
      new ApiError('Contribution limit exceeded. Please try again later.', 429, {
        code: 'CONTRIBUTION_QUOTA_EXCEEDED',
        retry_after_seconds: 1_723,
        can_upgrade: false,
      }),
    )
    render(<SubmitLinkForm />)
    fireEvent.change(screen.getByRole('textbox', { name: /url/i }), {
      target: { value: 'https://example.com/article' },
    })
    fireEvent.submit(document.querySelector('[data-pw="submit-link-form"]')!)

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(
      'You have reached the posting limit. You can try again in 29 minutes.',
    )
    expect(screen.queryByRole('link', { name: 'View plans' })).toBeNull()
  })

  it('asks before leaving only while a typed link is not submitted', async () => {
    const { promise, resolve } = Promise.withResolvers<never>()
    mockCreateLinkPost.mockReturnValue(promise)
    renderWithSiteLink(<SubmitLinkForm />)
    expect(askedBeforeLeaving()).toBe(false)
    fireEvent.change(screen.getByRole('textbox', { name: /url/i }), {
      target: { value: 'https://example.com/article' },
    })
    expect(askedBeforeLeaving()).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }))
    fireEvent.submit(document.querySelector('[data-pw="submit-link-form"]')!)
    expect(askedBeforeLeaving()).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }))
    resolve({ post: { id: 'post-1', post_type: 'link', slug: 'my-link' } } as never)
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/link/my-link'))
    expect(askedBeforeLeaving()).toBe(false)
  })
})
