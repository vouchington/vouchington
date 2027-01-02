import '@/test-helpers/i18n/mock-json-messages'
import { cardViewer } from '@/test-helpers/app/mixed-cards.mock-support'
import { bookmarkEntity } from '@/lib/api/client/bookmarks'
import { listsPage } from '@/test-helpers/app/lists-feed'
import { navMockModule } from '@/test-helpers/next-navigation-mock'
import { get } from '@/test-helpers/lib/api/user-shares-requests'
import { LocaleProvider } from '@/lib/i18n/ui-locale-context'
import { loadJsonMessages } from '@/lib/i18n/load-json-messages'
import { mergeMessages } from '@/lib/i18n/use-translations'
import { formatUtcDate } from '@ts-shared/utils/format'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { userEvent } from 'storybook/test'
import { describe, expect, it, vi } from 'vitest'
import SharedPage, { generateMetadata } from './page'

const { viewer, remove, refresh, error } = vi.hoisted(() => ({
  viewer: vi.fn<VitestLooseMock>(),
  remove: vi.fn<VitestLooseMock>(),
  refresh: vi.fn<VitestLooseMock>(),
  error: vi.fn<VitestLooseMock>(),
}))
vi.mock(import('@/lib/auth/get-current-user'), () => ({ getCurrentUser: viewer }))
vi.mock(import('@/lib/api/client/bookmarks'), () => ({
  bookmarkEntity: vi.fn<VitestLooseMock>().mockResolvedValue(undefined),
  unbookmarkEntity: vi.fn<VitestLooseMock>(),
}))
vi.mock(import('@/lib/api/server/users'), async original => ({
  ...(await original()),
  getUserProfile: vi
    .fn<VitestLooseMock>()
    .mockResolvedValue({ user: { id: 'u', username: 'alice' } }),
}))
vi.mock(import('@/lib/api/client/post-follower-distributions'), () => ({ deleteShare: remove }))
vi.mock(import('@/lib/on-error'), () => ({ default: error, onSuccess: vi.fn<VitestLooseMock>() }))
vi.mock(
  import('next/navigation'),
  () =>
    ({
      ...navMockModule,
      useRouter: () => ({ ...navMockModule.useRouter(), refresh }),
      notFound: () => {
        throw new Error('notFound')
      },
    }) as unknown as typeof import('next/navigation'),
)
vi.mock(import('@/lib/i18n/get-resolved-ui-locale'), () => ({
  getResolvedUiLocale: async () => 'en' as const,
}))

const params = Promise.resolve({ idOrUsername: 'alice' })
const share = {
  id: 's',
  entity_type: 'post',
  entity_id: 'Science',
  note: 'Worth reading',
  post_type: 'discussion',
  title: 'Science',
  shared_at: '2026-01-01T00:00:00Z',
}

describe('Shared profile page', () => {
  it('keeps a shared article and post visible with Hide active after hiding them', async () => {
    viewer.mockResolvedValue({ id: 'reader' })
    get.mockResolvedValue({
      ...listsPage(['Science', 'article']),
      shares_visibility: 'everyone',
      results: [
        share,
        {
          shared_at: share.shared_at,
          note: null,
          id: 'rss',
          entity_type: 'rss_feed_item',
          entity_id: 'article',
          title: 'article',
        },
      ],
      page_info: { has_next_page: false },
    })
    await cardViewer.withImplementation(
      () => ({ id: 'reader' }),
      async () => {
        render(await SharedPage({ params, searchParams: Promise.resolve({}) }))
        const controls = screen.getAllByRole('button', { name: 'Hide', pressed: false })
        expect(controls).toHaveLength(2)
        for (const button of controls) fireEvent.click(button)
        await waitFor(() => expect(bookmarkEntity).toHaveBeenCalledTimes(2))
        expect(screen.getAllByRole('button', { name: 'Unhide', pressed: true })).toHaveLength(2)
      },
    )
  })

  it('shows public RSS, the note and the next page to a visitor', async () => {
    viewer.mockResolvedValue(null)
    get.mockResolvedValue({
      ...listsPage(['Science']),
      shares_visibility: 'everyone',
      results: [share],
      page_info: { has_next_page: true, end_cursor: 'next' },
    })
    expect((await generateMetadata({ params })).title).toBeTruthy()
    mergeMessages('fr', await loadJsonMessages('fr'))
    render(
      <LocaleProvider locale='fr'>
        {await SharedPage({ params, searchParams: Promise.resolve({ after: 'prev' }) })}
      </LocaleProvider>,
    )
    expect(screen.getByText(formatUtcDate(share.shared_at, 'fr'))).toHaveAttribute(
      'datetime',
      share.shared_at,
    )
    expect(get).toHaveBeenCalledWith('/api/v1/users/alice/shares', {
      searchParams: { after: 'prev', limit: 25 },
    })
    // The note keeps its own unknown language and direction, whatever the reader's locale.
    expect(screen.getByText('Worth reading')).toHaveAttribute('dir', 'auto')
    expect(screen.getByText('Worth reading')).toHaveAttribute('lang', '')
    expect(screen.getByRole('link', { name: 'RSS feed' })).toHaveAttribute(
      'href',
      '/rss/users/u/shared',
    )
    expect(screen.getByRole('link', { name: 'Next page' })).toHaveAttribute(
      'href',
      '/user/alice/shared?after=next',
    )
    expect(screen.getByRole('link', { name: 'Science' })).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Remove' })).toBeNull()
  })

  it('focuses the next card after each removal, including an unavailable share', async () => {
    viewer.mockResolvedValue({ id: 'u' })
    get.mockResolvedValue({
      ...listsPage(['Science', 'Nature']),
      shares_visibility: 'followers',
      results: [
        share,
        { ...share, id: 'second', entity_id: 'Nature', title: 'Nature' },
        { id: 'another', unavailable: true, note: 'بالعربية', shared_at: share.shared_at },
      ],
      page_info: { has_next_page: false },
    })
    remove.mockResolvedValue(undefined)
    render(await SharedPage({ params, searchParams: Promise.resolve({}) }))
    expect(screen.getByText('Item unavailable')).toBeVisible()
    expect(screen.getByText('بالعربية')).toHaveAttribute('dir', 'auto')
    const [first, second] = screen.getAllByRole('button', { name: 'Remove' })
    const available = screen.getByRole('link', { name: 'Nature' }).closest('[data-focus-row]')
    const unavailable = screen.getByText('Item unavailable').closest('[data-focus-row]')
    first!.focus()
    await userEvent.keyboard('{Enter}')
    await waitFor(() => expect(available).toHaveFocus())
    await userEvent.keyboard('{Enter}')
    expect(remove).toHaveBeenCalledExactlyOnceWith('s')
    second!.focus()
    await userEvent.keyboard('{Enter}')
    await waitFor(() => expect(unavailable).toHaveFocus())
    await userEvent.keyboard('{Enter}')
    expect(remove).toHaveBeenCalledTimes(2)
    expect(remove).toHaveBeenNthCalledWith(2, 'second')
    expect(screen.getByRole('button', { name: 'Remove' })).not.toHaveFocus()
  })

  it('lets the owner remove an unavailable share without a source link', async () => {
    viewer.mockResolvedValue({ id: 'u' })
    const note = 'أنصح بقراءته'
    get.mockResolvedValue({
      ...listsPage(['Science']),
      shares_visibility: 'nobody',
      results: [share, { id: 'hidden', shared_at: share.shared_at, note, unavailable: true }],
      page_info: { has_next_page: false },
    })
    remove.mockResolvedValue(undefined)
    render(await SharedPage({ params, searchParams: Promise.resolve({}) }))
    const buttons = screen.getAllByRole('button', { name: 'Remove' })
    expect(buttons).toHaveLength(2)
    const first = buttons[0]!
    first.focus()
    fireEvent.click(first)
    await waitFor(() => expect(first).not.toBeInTheDocument())
    expect(screen.getByText('Item unavailable')).toBeInTheDocument()
    const card = within(screen.getByRole('article'))
    expect(card.getByText('Shared by')).toBeVisible()
    expect(card.getAllByRole('link')).toEqual([card.getByRole('link', { name: '@alice' })])
    expect(card.getAllByRole('button')).toEqual([card.getByRole('button', { name: 'Remove' })])
    expect(card.queryByRole('menu')).toBeNull()
    expect(screen.getByText(note)).toHaveAttribute('dir', 'auto')
    expect(screen.getByText(note)).toHaveAttribute('lang', '')
    expect(screen.getByText('Jan 1, 2026')).toHaveAttribute('datetime', share.shared_at)
    const button = screen.getByRole('button', { name: 'Remove' })
    button.focus()
    fireEvent.click(button)
    await waitFor(() => expect(screen.getByText('No items yet')).toHaveFocus())
    expect(remove).toHaveBeenCalledWith('hidden')
  })

  it('omits an unavailable share and its note for a visitor', async () => {
    viewer.mockResolvedValue(null)
    get.mockResolvedValue({
      ...listsPage(['Science']),
      shares_visibility: 'everyone',
      results: [
        share,
        { id: 'hidden', shared_at: share.shared_at, note: 'Owner only', unavailable: true },
      ],
      page_info: { has_next_page: false },
    })
    render(await SharedPage({ params, searchParams: Promise.resolve({}) }))
    expect(screen.getByRole('link', { name: 'Science' })).toBeVisible()
    expect(screen.queryByText('Item unavailable')).toBeNull()
    expect(screen.queryByText('Owner only')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Remove' })).toBeNull()
  })

  it('allows an owner to retry deletion and refreshes after success', async () => {
    viewer.mockResolvedValue({ id: 'u' })
    get.mockResolvedValue({
      ...listsPage(['Science']),
      shares_visibility: 'followers',
      results: [{ ...share, note: null }],
      page_info: { has_next_page: false },
    })
    remove.mockRejectedValueOnce(new Error('failed')).mockResolvedValueOnce(undefined)
    render(await SharedPage({ params, searchParams: Promise.resolve({}) }))
    expect(screen.queryByText('Worth reading')).toBeNull()
    const button = screen.getByRole('button', { name: 'Remove' })
    button.focus()
    fireEvent.click(button)
    await waitFor(() => expect(error).toHaveBeenCalled())
    expect(button).toHaveFocus()
    fireEvent.click(button)
    await waitFor(() => expect(refresh).toHaveBeenCalled())
    expect(remove).toHaveBeenCalledWith('s')
  })

  it('shows the next page link instead of the empty state when an empty page has more', async () => {
    viewer.mockResolvedValue(null)
    get.mockResolvedValue({
      ...listsPage([]),
      shares_visibility: 'everyone',
      results: [],
      page_info: { has_next_page: true, end_cursor: 'next' },
    })
    render(await SharedPage({ params, searchParams: Promise.resolve({}) }))
    expect(screen.queryByText('No items yet')).toBeNull()
    expect(screen.getByRole('link', { name: 'Next page' })).toHaveAttribute(
      'href',
      '/user/alice/shared?after=next',
    )
  })
})
