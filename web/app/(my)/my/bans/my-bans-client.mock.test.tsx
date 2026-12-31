import { renderToString } from 'react-dom/server'
import { ApiError } from '@vouchington/api-client'
import { nativeSelectMock } from '@/test-helpers/native-select-mock'
import { navMockModule } from '@/test-helpers/next-navigation-mock'
import { asksThenStays, renderWithSiteLink } from '@/test-helpers/unsaved-changes'
import { createModerationAppeal } from '@/lib/api/client/appeals'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { MyBansResponse } from '@/types/my'
import { MyBansClient } from './my-bans-client'

const { mockListMyBans } = vi.hoisted(() => ({ mockListMyBans: vi.fn<VitestLooseMock>() }))

vi.mock(import('@/lib/api/client/bans'), () => ({ listMyBans: mockListMyBans }))

vi.mock(import('next/navigation'), () => navMockModule)
vi.mock(import('@/components/ui/select'), () => nativeSelectMock())
vi.mock(import('@/lib/api/client/appeals'), () => ({
  createModerationAppeal: vi.fn<VitestLooseMock>(),
}))
vi.mock(
  import('@/hooks/use-turnstile-token'),
  () =>
    ({
      useTurnstileToken: () => ({ token: 'test-token', reset: vi.fn<VitestLooseMock>() }),
    }) as unknown as typeof import('@/hooks/use-turnstile-token'),
)
vi.mock(import('@/components/shared/turnstile-field'), () => ({ TurnstileField: () => null }))

const emptyData: MyBansResponse = {
  bans: [],
  page_info: { has_next_page: false, end_cursor: null, start_cursor: null },
}

const dataWithBan: MyBansResponse = {
  bans: [
    {
      id: 'ban-1',
      community_id: 'community-1',
      community_slug: 'credit-cards',
      community_name: 'Credit Cards',
      user_id: 'user-1',
      reason: 'Violation of community rules.',
      expires_at: null,
      created_at: '2026-05-31T00:00:00.000Z',
      updated_at: '2026-05-31T00:00:00.000Z',
      lifted_at: null,
      __entity_type: 'community_ban',
    },
  ],
  page_info: { has_next_page: false, end_cursor: null, start_cursor: null },
}

describe('MyBansClient', () => {
  it('lets the member copy and dismiss an unsent appeal after the ban disappears', async () => {
    vi.mocked(createModerationAppeal).mockRejectedValueOnce(
      new ApiError('Ban no longer active', 404),
    )
    renderWithSiteLink(<MyBansClient initialData={dataWithBan} />)
    fireEvent.click(screen.getByRole('button', { name: 'File an appeal' }))
    fireEvent.change(await screen.findByRole('combobox', { name: 'Reason' }), {
      target: { value: 'incorrect_facts' },
    })
    const draft = 'The complaint refers to a different post.'
    fireEvent.change(screen.getByRole('textbox', { name: 'Statement' }), {
      target: { value: draft },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Submit appeal' }))
    expect(await screen.findByText('You have no active community bans.')).toBeVisible()
    expect(screen.queryByRole('button', { name: 'File an appeal' })).not.toBeInTheDocument()
    const copy = screen.getByRole('textbox', { name: 'Statement' })
    expect(copy).toHaveValue(draft)
    expect(copy).toHaveAttribute('readonly')
    expect(asksThenStays()).toBe(true)
    const close = screen.getByRole('button', { name: 'Close' })
    close.focus()
    fireEvent.click(close)
    await waitFor(() =>
      expect(screen.getByText('You have no active community bans.')).toHaveFocus(),
    )
    expect(copy).not.toBeInTheDocument()
    expect(asksThenStays()).toBe(false)
    expect(screen.queryByRole('list')).not.toBeInTheDocument()
  })

  it('shows empty state when there are no bans', () => {
    render(<MyBansClient initialData={emptyData} />)

    expect(screen.getByText('You have no active community bans.')).toBeVisible()
    expect(screen.queryByRole('list')).not.toBeInTheDocument()
  })

  it('renders a list of bans when bans exist', () => {
    render(<MyBansClient initialData={dataWithBan} />)

    expect(screen.getByRole('list')).toBeInTheDocument()
    expect(screen.getByText('Violation of community rules.')).toBeVisible()
    expect(screen.queryByText(/^Expires/)).not.toBeInTheDocument()
  })

  it('renders the appeal dialog trigger for each ban', () => {
    render(<MyBansClient initialData={dataWithBan} />)

    expect(screen.getByRole('button', { name: 'File an appeal' })).toBeInTheDocument()
  })

  it('shows community link when community_slug is set', () => {
    render(<MyBansClient initialData={dataWithBan} />)

    const link = screen.getByRole('link', { name: 'Credit Cards' })
    expect(link).toBeInTheDocument()
    expect(link).toHaveAttribute('href', '/communities/credit-cards')
  })

  it('shows no-reason placeholder when reason is null', () => {
    const data: MyBansResponse = {
      bans: [{ ...dataWithBan.bans[0]!, reason: null }],
      page_info: { has_next_page: false, end_cursor: null, start_cursor: null },
    }
    render(<MyBansClient initialData={data} />)

    expect(screen.getByText('No reason was provided.')).toBeVisible()
  })

  it('keeps the future expiry date visible through hydration', () => {
    const expiresAt = '2099-01-14T00:00:00.000Z'
    const data = {
      ...dataWithBan,
      bans: [{ ...dataWithBan.bans[0]!, expires_at: expiresAt }],
    }
    const page = <MyBansClient initialData={data} />
    const container = document.createElement('div')
    document.body.append(container)
    container.innerHTML = renderToString(page)
    expect(screen.getByText('Expires:')).toHaveTextContent('Expires: Jan 14, 2099')

    render(page, { container, hydrate: true })

    expect(screen.getByText('Expires:')).toHaveTextContent('Expires: Jan 14, 2099')
    expect(screen.getByText('Jan 14, 2099')).toHaveAttribute('datetime', expiresAt)
  })

  it('shows load-more button when has_next_page is true', () => {
    const data: MyBansResponse = {
      bans: [{ ...dataWithBan.bans[0]! }],
      page_info: { has_next_page: true, end_cursor: 'cursor-abc', start_cursor: null },
    }
    render(<MyBansClient initialData={data} />)
    expect(screen.getByRole('button', { name: 'Load more' })).toBeInTheDocument()
  })

  it('does not show load-more button when has_next_page is false', () => {
    render(<MyBansClient initialData={dataWithBan} />)
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument()
  })

  it('loads more bans when load-more button is clicked', async () => {
    const extraBan: MyBansResponse['bans'][0] = {
      id: 'ban-2',
      community_id: 'community-2',
      community_slug: 'investing',
      community_name: 'Investing',
      user_id: 'user-1',
      reason: null,
      expires_at: null,
      created_at: '2026-06-01T00:00:00.000Z',
      updated_at: '2026-06-01T00:00:00.000Z',
      lifted_at: null,
      __entity_type: 'community_ban',
    }
    mockListMyBans.mockResolvedValueOnce({
      bans: [{ ...dataWithBan.bans[0]!, reason: 'Updated reason.' }, extraBan],
      page_info: { has_next_page: false, end_cursor: null, start_cursor: null },
    })

    const data: MyBansResponse = {
      bans: [{ ...dataWithBan.bans[0]! }],
      page_info: { has_next_page: true, end_cursor: 'cursor-abc', start_cursor: null },
    }
    render(<MyBansClient initialData={data} />)

    fireEvent.click(screen.getByRole('button', { name: 'Load more' }))

    await waitFor(() => {
      expect(mockListMyBans).toHaveBeenCalledWith('cursor-abc')
      expect(screen.getByText('No reason was provided.')).toBeInTheDocument()
    })
    expect(screen.getAllByRole('button', { name: 'File an appeal' })).toHaveLength(2)
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument()
  })
})
