import { act, configure, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { navMockModule, createNavMock } from '@/test-helpers/next-navigation-mock'
import { ApiError } from '@vouchington/api-client'
import { createCopyrightNotice } from '@/lib/api/client/copyright-notices'
import { resolveCopyrightNoticeTargets } from '@/lib/api/client/copyright-notice-targets'
import { CopyrightNoticeForm } from './copyright-notice-form'

configure({ testIdAttribute: 'data-pw' })

vi.mock(import('@/lib/auth/context'), () => ({
  useAuth: () => ({
    currentUser: {
      id: 'claimant-user',
      username: 'current-claimant',
      roles: [],
      account_type: null,
    },
    isAuthenticated: true,
  }),
}))

vi.mock(import('next/navigation'), () => navMockModule)

const useTurnstileTokenMock = vi.hoisted(() =>
  vi.fn<VitestLooseMock>(() => ({
    token: 'turnstile-token',
    reset: () => {},
    containerRef: () => {},
    isError: false,
    alwaysApprove: true,
  })),
)
vi.mock(import('@/hooks/use-turnstile-token'), () => ({
  useTurnstileToken: useTurnstileTokenMock,
}))

vi.mock(import('@/components/shared/turnstile-field'), () => ({ TurnstileField: () => null }))

vi.mock(import('@/lib/api/client/copyright-notices'), () => ({
  createCopyrightNotice: vi.fn<typeof createCopyrightNotice>(),
}))

vi.mock(import('@/lib/api/client/copyright-notice-targets'), async importOriginal => ({
  ...(await importOriginal()),
  resolveCopyrightNoticeTargets: vi.fn<typeof resolveCopyrightNoticeTargets>(),
}))

const toastMock = vi.hoisted(() => ({
  error: vi.fn<(message: string) => void>(),
  success: vi.fn<(message: string) => void>(),
}))
vi.mock(import('sonner'), () => ({ toast: toastMock }) as unknown as typeof import('sonner'))

const mockCreateNotice = vi.mocked(createCopyrightNotice)
const mockResolveTargets = vi.mocked(resolveCopyrightNoticeTargets)
const mockNav = createNavMock()

describe('CopyrightNoticeForm', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockNav.reset()
  })

  it('shows the Turnstile widget only when interaction is needed, so no empty gap precedes submit', () => {
    render(<CopyrightNoticeForm />)
    expect(useTurnstileTokenMock).toHaveBeenCalledWith(
      'copyright-notices.create',
      'interaction-only',
    )
  })

  it('discloses what a case shows about the filer before submission', () => {
    render(<CopyrightNoticeForm />)

    expect(screen.getByRole('link', { name: 'profile' })).toHaveAttribute(
      'href',
      '/user/current-claimant',
    )
    expect(screen.getByText(/never show the legal name you give in a notice/i)).toBeInTheDocument()
    expect(
      screen.getByText(/public profile name and a link to your profile on accepted cases/i),
    ).toBeInTheDocument()
    expect(screen.getByText(/contact details and signature stay private/i)).toBeInTheDocument()
  })

  it('warns about §512(f) misrepresentation liability above the submit button', () => {
    render(<CopyrightNoticeForm />)

    const warning = screen.getByRole('note')
    expect(warning.textContent).toMatch(/512\(f\).*that material is infringing.*attorneys' fees/i)
    expect(warning.textContent).toMatch(/fair use/i)
    expect(screen.getByRole('link', { name: 'How copyright complaints work' })).toHaveAttribute(
      'href',
      '/article/copyright-complaints',
    )
    expect(
      warning.compareDocumentPosition(screen.getByRole('button', { name: 'Submit notice' })),
    ).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
  })

  it('resolves a hosted-use URL and submits only selected images without exposing raw IDs', async () => {
    mockResolveTargets.mockResolvedValue([
      {
        surface: 'post-image',
        post_id: '019f0000-0000-7000-8000-000000000001',
        image_id: '019f0000-0000-7000-8000-000000000002',
        target_url: 'https://voucha.ai/discussion/hosted-material',
        order_index: 0,
        caption: 'Claimed image',
      },
      {
        surface: 'post-image',
        post_id: '019f0000-0000-7000-8000-000000000001',
        image_id: '019f0000-0000-7000-8000-000000000003',
        target_url: 'https://voucha.ai/discussion/hosted-material',
        order_index: 1,
        caption: '',
      },
    ])
    mockCreateNotice.mockResolvedValue({
      copyright_notice: { id: '019f0000-0000-7000-8000-000000000004' },
      is_duplicate: false,
    })
    render(<CopyrightNoticeForm />)

    expect(screen.queryByLabelText('Hosted post ID')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Hosted image ID')).not.toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Hosted use URL'), {
      target: { value: 'https://voucha.ai/discussion/hosted-material' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Find hosted material' }))
    await waitFor(() => {
      expect(mockResolveTargets).toHaveBeenCalledWith(
        'https://voucha.ai/discussion/hosted-material',
        expect.any(Function),
      )
    })
    fireEvent.click(await screen.findByLabelText('Hosted image 2: Image 2'))
    fireEvent.change(screen.getByLabelText('Full legal name'), { target: { value: 'Claimant' } })
    fireEvent.change(screen.getByLabelText('Mailing address'), { target: { value: '1 Main St' } })
    fireEvent.change(screen.getByLabelText('Email address'), {
      target: { value: 'tests+51c2846f@voucha.ai' },
    })
    fireEvent.change(screen.getByLabelText('Copyrighted work'), {
      target: { value: 'Claimed photograph' },
    })
    fireEvent.change(screen.getByLabelText('Electronic signature'), {
      target: { value: 'Claimant' },
    })
    fireEvent.click(screen.getByLabelText(/good-faith belief/i))
    fireEvent.click(screen.getByLabelText(/under penalty of perjury/i))
    fireEvent.click(screen.getByRole('button', { name: 'Submit notice' }))

    await waitFor(() => {
      expect(mockCreateNotice).toHaveBeenCalledWith(
        {
          claimant_display_name: 'Claimant',
          claimant_contact: '1 Main St',
          claimant_email: 'tests+51c2846f@voucha.ai',
          work_description: 'Claimed photograph',
          electronic_signature: 'Claimant',
          has_good_faith_belief: true,
          has_accuracy_authority_under_penalty_of_perjury: true,
          targets: [
            {
              surface: 'post-image',
              post_id: '019f0000-0000-7000-8000-000000000001',
              image_id: '019f0000-0000-7000-8000-000000000003',
              target_url: 'https://voucha.ai/discussion/hosted-material',
            },
          ],
          cf_turnstile_response: 'turnstile-token',
        },
        'user:claimant-user',
      )
    })
    await waitFor(() => expect(mockNav.push).toHaveBeenCalledWith('/copyright/notices'))
    expect(screen.queryByTestId('copyright-guest-receipt')).not.toBeInTheDocument()
  })

  async function fillNotice() {
    mockResolveTargets.mockResolvedValue([
      {
        surface: 'post-image',
        post_id: '019f0000-0000-7000-8000-000000000001',
        image_id: '019f0000-0000-7000-8000-000000000002',
        target_url: 'https://voucha.ai/discussion/hosted-material',
        order_index: 0,
        caption: 'Claimed image',
      },
    ])
    render(<CopyrightNoticeForm />)
    fireEvent.change(screen.getByLabelText('Hosted use URL'), {
      target: { value: 'https://voucha.ai/discussion/hosted-material' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Find hosted material' }))
    expect(await screen.findByLabelText('Hosted image 1: Claimed image')).toBeInTheDocument()
    fireEvent.click(screen.getByLabelText('Hosted image 1: Claimed image'))
    fireEvent.change(screen.getByLabelText('Full legal name'), { target: { value: 'Claimant' } })
    fireEvent.change(screen.getByLabelText('Mailing address'), { target: { value: '1 Main St' } })
    fireEvent.change(screen.getByLabelText('Email address'), {
      target: { value: 'tests+51c2846f@voucha.ai' },
    })
    fireEvent.change(screen.getByLabelText('Copyrighted work'), {
      target: { value: 'Claimed photograph' },
    })
    fireEvent.change(screen.getByLabelText('Electronic signature'), {
      target: { value: 'Claimant' },
    })
    fireEvent.click(screen.getByLabelText(/good-faith belief/i))
    fireEvent.click(screen.getByLabelText(/under penalty of perjury/i))
  }

  async function submitFilledNotice() {
    await fillNotice()
    fireEvent.click(screen.getByRole('button', { name: 'Submit notice' }))
    await waitFor(() => expect(mockCreateNotice).toHaveBeenCalled())
  }

  it('keeps the selected image when a lookup fails during notice submission', async () => {
    await fillNotice()
    const lookup = Promise.withResolvers<never>()
    const notice = Promise.withResolvers<never>()
    mockResolveTargets.mockReturnValueOnce(lookup.promise)
    mockCreateNotice.mockReturnValueOnce(notice.promise)
    const find = screen.getByRole('button', { name: 'Find hosted material' })
    fireEvent.click(find)
    expect(mockResolveTargets).toHaveBeenCalledTimes(2)
    fireEvent.click(screen.getByRole('button', { name: 'Submit notice' }))
    expect(mockCreateNotice).toHaveBeenCalledOnce()
    await act(async () => lookup.reject(new Error('Lookup failed')))
    await act(async () => notice.reject(new Error('Submission failed')))

    expect(screen.getByRole('checkbox', { name: /Claimed image/ })).toBeChecked()
    expect(find).toBeEnabled()
  })

  it('resets captcha after a failed notice submission', async () => {
    mockCreateNotice.mockRejectedValue(new Error('network'))
    await submitFilledNotice()
    expect(mockCreateNotice).toHaveBeenCalledOnce()
  })

  it('shows catalog retry instructions while the same notice is still being processed', async () => {
    mockCreateNotice.mockRejectedValue(
      new ApiError('Concurrent submission conflict', 409, {
        code: 'copyright_submission_in_progress',
      }),
    )
    await submitFilledNotice()
    await waitFor(() => {
      expect(toastMock.error).toHaveBeenCalledWith(
        'Your submission is still being processed. Try again in a moment.',
      )
    })
  })

  it('shows catalog copy when the notice names more items than the cap allows', async () => {
    mockCreateNotice.mockRejectedValue(
      new ApiError('Copyright notice target limit reached', 422, {
        code: 'COPYRIGHT_TARGET_LIMIT_REACHED',
      }),
    )
    await submitFilledNotice()
    await waitFor(() => {
      expect(toastMock.error).toHaveBeenCalledWith(
        'This notice names too many items. Remove one and try again.',
      )
    })
  })
})
