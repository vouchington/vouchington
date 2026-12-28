import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { navMockModule, createNavMock } from '@/test-helpers/next-navigation-mock'
import {
  createCopyrightAppeal,
  createCopyrightCounterNotice,
} from '@/lib/api/client/copyright-notices'

const { turnstileReset } = vi.hoisted(() => ({
  turnstileReset: vi.fn<() => void>(),
}))

vi.mock(import('next/navigation'), () => navMockModule)

vi.mock(import('@/hooks/use-turnstile-token'), () => ({
  useTurnstileToken: () => ({
    token: 'turnstile-token',
    reset: turnstileReset,
    containerRef: vi.fn<(node: HTMLDivElement | null) => void>(),
    isError: false,
    alwaysApprove: true,
  }),
}))

vi.mock(import('@/components/shared/turnstile-field'), () => ({
  TurnstileField: () => null,
}))

vi.mock(import('@/lib/api/client/copyright-notices'), () => ({
  createCopyrightAppeal: vi.fn<typeof createCopyrightAppeal>(),
  createCopyrightCounterNotice: vi.fn<typeof createCopyrightCounterNotice>(),
}))

import { CopyrightAppealForm } from './copyright-appeal-form'
import { CopyrightCounterNoticeForm } from './copyright-response-forms'

const mockNav = createNavMock()
const mockCreateAppeal = vi.mocked(createCopyrightAppeal)
const mockCreateCounterNotice = vi.mocked(createCopyrightCounterNotice)
const noticeId = '019f0000-0000-7000-8000-000000000001'
const targetIds = ['019f0000-0000-7000-8000-000000000002', '019f0000-0000-7000-8000-000000000003']

function fillCounterNotice() {
  fireEvent.change(screen.getByLabelText('Full legal name'), { target: { value: 'Poster' } })
  fireEvent.change(screen.getByLabelText('Mailing address'), { target: { value: '1 Main St' } })
  fireEvent.change(screen.getByLabelText('Telephone'), { target: { value: '555-0100' } })
  fireEvent.change(screen.getByLabelText('Electronic signature'), { target: { value: 'Poster' } })
  fireEvent.click(screen.getByLabelText(/good-faith belief the material was removed/i))
  fireEvent.click(screen.getByLabelText(/consent to the jurisdiction/i))
  fireEvent.click(screen.getByLabelText(/accept service of process/i))
}

describe('copyright response forms', () => {
  beforeEach(() => {
    mockNav.reset()
    vi.clearAllMocks()
    mockCreateAppeal.mockResolvedValue({
      copyright_submission: { id: '019f0000-0000-7000-8000-000000000004' },
      is_duplicate: false,
    })
    mockCreateCounterNotice.mockResolvedValue({
      copyright_submission: { id: '019f0000-0000-7000-8000-000000000005' },
      is_duplicate: false,
    })
  })

  it('submits an appeal only for the selected respondable targets', async () => {
    render(
      <CopyrightAppealForm
        noticeId={noticeId}
        targetIds={targetIds}
      />,
    )
    fireEvent.change(screen.getByLabelText('Why should this action be changed?'), {
      target: { value: 'This material is mine.' },
    })
    fireEvent.click(screen.getByRole('checkbox', { name: 'Affected material 2' }))
    fireEvent.click(screen.getByRole('button', { name: 'Submit appeal' }))

    await waitFor(() => {
      expect(mockCreateAppeal).toHaveBeenCalledWith(noticeId, {
        reason: 'This material is mine.',
        target_ids: [targetIds[0]],
        cf_turnstile_response: 'turnstile-token',
      })
    })
  })

  it('locks the appeal while it is being submitted', async () => {
    const create = Promise.withResolvers<never>()
    mockCreateAppeal.mockReturnValueOnce(create.promise)
    render(
      <CopyrightAppealForm
        noticeId={noticeId}
        targetIds={targetIds}
      />,
    )
    const reason = screen.getByLabelText('Why should this action be changed?')
    fireEvent.change(reason, { target: { value: 'This material is mine.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Submit appeal' }))

    expect(reason).toBeDisabled()
    expect(screen.getByRole('checkbox', { name: 'Affected material 2' })).toBeDisabled()
    create.reject(new Error('Submit failed'))
    await waitFor(() => expect(reason).toBeEnabled())
    expect(reason).toHaveValue('This material is mine.')
  })

  it('warns about §512(f) misrepresentation liability above the counter-notice submit', () => {
    render(
      <CopyrightCounterNoticeForm
        noticeId={noticeId}
        targetIds={targetIds}
      />,
    )

    const warning = screen.getByRole('note')
    expect(warning.textContent).toMatch(
      /512\(f\).*removed or disabled by mistake or misidentification.*attorneys' fees/i,
    )
    expect(screen.getByRole('link', { name: 'How copyright complaints work' })).toHaveAttribute(
      'href',
      '/article/copyright-complaints',
    )
    expect(
      warning.compareDocumentPosition(
        screen.getByRole('button', { name: 'Submit counter-notice' }),
      ),
    ).toBe(Node.DOCUMENT_POSITION_FOLLOWING)
  })

  it('discloses counter-notice forwarding and submits only selected targets', async () => {
    render(
      <CopyrightCounterNoticeForm
        noticeId={noticeId}
        targetIds={targetIds}
      />,
    )
    expect(
      screen.getByText(/forward your name, address, telephone number, electronic signature/i),
    ).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Full legal name'), { target: { value: 'Poster' } })
    fireEvent.change(screen.getByLabelText('Mailing address'), { target: { value: '1 Main St' } })
    fireEvent.change(screen.getByLabelText('Telephone'), { target: { value: '555-0100' } })
    fireEvent.change(screen.getByLabelText('Electronic signature'), { target: { value: 'Poster' } })
    fireEvent.click(screen.getByLabelText(/good-faith belief the material was removed/i))
    fireEvent.click(screen.getByLabelText(/consent to the jurisdiction/i))
    fireEvent.click(screen.getByLabelText(/accept service of process/i))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Affected material 2' }))
    fireEvent.click(screen.getByRole('button', { name: 'Submit counter-notice' }))

    await waitFor(() => {
      expect(mockCreateCounterNotice).toHaveBeenCalledWith(noticeId, {
        name: 'Poster',
        address: '1 Main St',
        telephone: '555-0100',
        electronic_signature: 'Poster',
        good_faith_misidentification_under_penalty_of_perjury: true,
        consent_to_federal_jurisdiction: true,
        consent_to_service_of_process: true,
        target_ids: [targetIds[0]],
        cf_turnstile_response: 'turnstile-token',
      })
    })
  })

  it('keeps the form usable after a counter-notice submission failure', async () => {
    mockCreateCounterNotice.mockRejectedValueOnce(new Error('network'))
    render(
      <CopyrightCounterNoticeForm
        noticeId={noticeId}
        targetIds={targetIds}
      />,
    )
    fireEvent.change(screen.getByLabelText('Full legal name'), { target: { value: 'Poster' } })
    fireEvent.change(screen.getByLabelText('Mailing address'), { target: { value: '1 Main St' } })
    fireEvent.change(screen.getByLabelText('Telephone'), { target: { value: '555-0100' } })
    fireEvent.change(screen.getByLabelText('Electronic signature'), { target: { value: 'Poster' } })
    fireEvent.click(screen.getByLabelText(/good-faith belief the material was removed/i))
    fireEvent.click(screen.getByLabelText(/consent to the jurisdiction/i))
    fireEvent.click(screen.getByLabelText(/accept service of process/i))
    fireEvent.click(screen.getByRole('button', { name: 'Submit counter-notice' }))
    await waitFor(() => {
      expect(mockCreateCounterNotice).toHaveBeenCalled()
      expect(turnstileReset).toHaveBeenCalled()
      expect(screen.getByRole('button', { name: 'Submit counter-notice' })).toBeEnabled()
    })
  })

  it('locks the form after a duplicate counter-notice so the consumed token is not posted again', async () => {
    mockCreateCounterNotice.mockResolvedValueOnce({
      copyright_submission: { id: '019f0000-0000-7000-8000-000000000005' },
      is_duplicate: true,
    })
    render(
      <CopyrightCounterNoticeForm
        noticeId={noticeId}
        targetIds={targetIds}
      />,
    )
    fillCounterNotice()
    fireEvent.click(screen.getByRole('button', { name: 'Submit counter-notice' }))

    await waitFor(() => {
      expect(mockCreateCounterNotice).toHaveBeenCalledTimes(1)
      expect(screen.getByRole('button', { name: 'Submit counter-notice' })).toBeDisabled()
      expect(turnstileReset).toHaveBeenCalled()
      expect(mockNav.push).toHaveBeenCalledWith(`/copyright/notices/${noticeId}`)
    })
    fireEvent.click(screen.getByRole('button', { name: 'Submit counter-notice' }))
    expect(mockCreateCounterNotice).toHaveBeenCalledTimes(1)
  })
})
