import { describe, expect, it, vi } from 'vitest'
import { configure, fireEvent, render, screen, waitFor } from '@testing-library/react'

// The component uses data-pw (not data-testid) per project conventions.
configure({ testIdAttribute: 'data-pw' })
import { OfficialReferralLinkForm } from '../official-referral-link-form'

const { getPage } = vi.hoisted(() => ({ getPage: vi.fn<VitestLooseMock>() }))
vi.mock(import('@/lib/api/client'), () => ({ getPaginatedPage: getPage }))

vi.mock(import('next/navigation'), () => ({
  useRouter: vi.fn<VitestLooseMock>(() => ({
    refresh: vi.fn<VitestLooseMock>(),
  })),
}))

vi.mock(import('@/lib/api/client/official-referral-links'), () => ({
  createOfficialReferralLink: vi.fn<VitestLooseMock>(),
  deleteOfficialReferralLink: vi.fn<VitestLooseMock>(),
}))

import {
  createOfficialReferralLink,
  deleteOfficialReferralLink,
} from '@/lib/api/client/official-referral-links'

const mockCreate = vi.mocked(createOfficialReferralLink)
const mockDelete = vi.mocked(deleteOfficialReferralLink)

vi.mock(import('@/lib/on-error'), () => ({
  default: vi.fn<VitestLooseMock>(),
  onSuccess: vi.fn<VitestLooseMock>(),
}))

describe('OfficialReferralLinkForm', () => {
  it('renders form inputs and empty table', () => {
    render(
      <OfficialReferralLinkForm
        referralProgramId='prog-1'
        initialData={{
          official_referral_links: [],
          page_info: { has_next_page: false, end_cursor: null, start_cursor: null },
        }}
      />,
    )
    expect(screen.getByTestId('official-referral-link-form')).toBeInTheDocument()
    expect(screen.getByTestId('official-referral-link-url-input')).toBeInTheDocument()
    expect(screen.getByTestId('official-referral-link-label-input')).toBeInTheDocument()
    expect(screen.getByTestId('official-referral-link-submit')).toBeInTheDocument()
    expect(screen.getByTestId('official-referral-links-table')).toBeInTheDocument()
  })

  it('keeps the first page and appends older official links by cursor', async () => {
    const first = { id: 'first', url: 'https://example.com/first', label: null, activated_at: null }
    const older = { ...first, id: 'older', url: 'https://example.com/older' }
    getPage.mockResolvedValueOnce({
      official_referral_links: [older],
      page_info: { has_next_page: false, end_cursor: null, start_cursor: null },
    })
    render(
      <OfficialReferralLinkForm
        referralProgramId='prog-1'
        initialData={{
          official_referral_links: [first],
          page_info: { has_next_page: true, end_cursor: 'next', start_cursor: null },
        }}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }))
    expect(await screen.findByText(older.url)).toBeInTheDocument()
    expect(screen.getByText(first.url)).toBeInTheDocument()
    expect(getPage).toHaveBeenCalledWith(
      '/api/v1/referral-programs/prog-1/official-referral-links',
      { after: 'next' },
    )
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument()
  })

  it('renders delete buttons for each existing link', () => {
    const links = [
      { id: 'link-1', url: 'https://example.com/ref/1', label: 'Link 1', activated_at: null },
      { id: 'link-2', url: 'https://example.com/ref/2', label: null, activated_at: null },
    ]
    render(
      <OfficialReferralLinkForm
        referralProgramId='prog-1'
        initialData={{
          official_referral_links: links,
          page_info: { has_next_page: false, end_cursor: null, start_cursor: null },
        }}
      />,
    )
    expect(screen.getAllByTestId('official-referral-link-delete')).toHaveLength(2)
  })

  it('locks the new link while it is being created, but not while another is deleted', async () => {
    const create = Promise.withResolvers<never>()
    const remove = Promise.withResolvers<never>()
    mockCreate.mockReturnValueOnce(create.promise)
    mockDelete.mockReturnValueOnce(remove.promise)
    const link = { id: 'link-1', url: 'https://example.com/1', label: null, activated_at: null }
    render(
      <OfficialReferralLinkForm
        referralProgramId='prog-1'
        initialData={{
          official_referral_links: [link],
          page_info: { has_next_page: false, end_cursor: null, start_cursor: null },
        }}
      />,
    )
    const url = screen.getByTestId('official-referral-link-url-input')
    fireEvent.change(url, { target: { value: 'https://example.com/ref/new' } })
    fireEvent.submit(screen.getByTestId('official-referral-link-form'))

    expect(url).toBeDisabled()
    create.reject(new Error('Create failed'))
    await waitFor(() => expect(url).toBeEnabled())
    expect(url).toHaveValue('https://example.com/ref/new')

    await waitFor(() => expect(screen.getByTestId('official-referral-link-delete')).toBeEnabled())
    fireEvent.click(screen.getByTestId('official-referral-link-delete'))
    await waitFor(() => expect(screen.getByTestId('official-referral-link-delete')).toBeDisabled())
    expect(url).toBeEnabled()
    remove.reject(new Error('Delete failed'))
    await waitFor(() => expect(screen.getByTestId('official-referral-link-delete')).toBeEnabled())
  })

  it('retires the local creation once confirmed so a later refresh can remove it', async () => {
    mockCreate.mockResolvedValue({ official_referral_link: { id: 'new-link' } })

    const { rerender } = render(
      <OfficialReferralLinkForm
        referralProgramId='prog-1'
        initialData={{
          official_referral_links: [],
          page_info: { has_next_page: false, end_cursor: null, start_cursor: null },
        }}
      />,
    )

    const urlInput = screen.getByTestId('official-referral-link-url-input')
    fireEvent.change(urlInput, { target: { value: 'https://example.com/ref/new' } })

    const form = screen.getByTestId('official-referral-link-form')
    fireEvent.submit(form)

    await waitFor(() => {
      expect(mockCreate).toHaveBeenCalledWith('prog-1', {
        url: 'https://example.com/ref/new',
        label: null,
      })
    })
    // The new row is added after the awaited create resolves, so it lands after the call is observed.
    const url = 'https://example.com/ref/new'
    expect(await screen.findByText(url)).toBeInTheDocument()
    // The row can appear while the create transition is still pending. With that work queued,
    // `rerender` can return before the new props are on screen, so let the transition finish.
    await waitFor(() => {
      expect(screen.getByTestId('official-referral-link-delete')).toBeEnabled()
    })
    const page_info = { has_next_page: false, end_cursor: null, start_cursor: null }
    rerender(
      <OfficialReferralLinkForm
        referralProgramId='prog-1'
        initialData={{
          page_info,
          official_referral_links: [
            { id: 'new-link', url, label: 'Confirmed', activated_at: null },
          ],
        }}
      />,
    )
    expect(screen.getByText('Confirmed')).toBeInTheDocument()
    rerender(
      <OfficialReferralLinkForm
        referralProgramId='prog-1'
        initialData={{
          page_info,
          official_referral_links: [],
        }}
      />,
    )
    expect(screen.queryByText(url)).not.toBeInTheDocument()
  })

  it('delete handler calls deleteOfficialReferralLink', async () => {
    mockDelete.mockResolvedValue(undefined)

    const links = [
      { id: 'link-1', url: 'https://example.com/ref/1', label: 'Link 1', activated_at: null },
    ]
    render(
      <OfficialReferralLinkForm
        referralProgramId='prog-1'
        initialData={{
          official_referral_links: links,
          page_info: { has_next_page: false, end_cursor: null, start_cursor: null },
        }}
      />,
    )

    const deleteBtn = screen.getByTestId('official-referral-link-delete')
    fireEvent.click(deleteBtn)

    await waitFor(() => {
      expect(mockDelete).toHaveBeenCalledWith('link-1')
    })
    // The row is removed after the awaited delete resolves, so it disappears after the call is observed.
    await waitFor(() => {
      expect(screen.queryByText('https://example.com/ref/1')).not.toBeInTheDocument()
    })
  })
})
