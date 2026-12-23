import { MenuDialogHost } from '@/components/ui/menu-dialog'
import { renderMenuItem } from '@/test-helpers/render-menu-item'
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { mergeMessages } from '@/lib/i18n/use-translations'
import { loadJsonMessages } from '@/lib/i18n/load-json-messages'
import { LocaleProvider } from '@/lib/i18n/ui-locale-context'
import { mockLucideReact } from '@/test-helpers/lucide-icons'
import type { ReactNode } from 'react'

vi.mock(import('lucide-react'), () =>
  mockLucideReact({
    List: () => <svg data-testid='list-icon' />,
    X: () => <svg data-testid='x-icon' />,
    Check: () => <svg data-testid='check-icon' />,
  }),
)

const { mockGetListsContaining, mockSearchMyLists, mockAddListRssFeedItem, mockAddListPost } =
  vi.hoisted(() => ({
    mockGetListsContaining: vi.fn<VitestLooseMock>(),
    mockSearchMyLists: vi.fn<VitestLooseMock>(),
    mockAddListRssFeedItem: vi.fn<VitestLooseMock>(),
    mockAddListPost: vi.fn<VitestLooseMock>(),
  }))

vi.mock(import('next/navigation'), async importOriginal => ({
  ...(await importOriginal()),
  useRouter: vi.fn<VitestLooseMock>(() => ({ refresh: vi.fn<VitestLooseMock>() })),
}))
vi.mock(import('@/lib/api/client/lists'), () => ({
  createList: vi.fn<VitestLooseMock>(),
  getListsContaining: mockGetListsContaining,
  searchMyLists: mockSearchMyLists,
  addListRssFeedItem: mockAddListRssFeedItem,
  addListPost: mockAddListPost,
  removeListRssFeedItem: vi.fn<VitestLooseMock>(),
  removeListPost: vi.fn<VitestLooseMock>(),
}))

vi.mock(
  import('@/components/ui/dropdown-menu'),
  () =>
    ({
      DropdownMenuItem: ({
        children,
        onSelect,
        ...props
      }: {
        children: ReactNode
        onSelect?: (e: Event) => void
        [k: string]: unknown
      }) => (
        <button
          type='button'
          onClick={() => onSelect?.(new Event('select'))}
          data-testid='dropdown-menu-item'
          {...props}
        >
          {children}
        </button>
      ),
    }) as unknown as typeof import('@/components/ui/dropdown-menu'),
)

vi.mock(
  import('@/components/ui/dialog'),
  () =>
    ({
      Dialog: ({
        open,
        children,
      }: {
        open: boolean
        children: ReactNode
        onOpenChange?: (open: boolean) => void
      }) => (open ? <div data-testid='dialog'>{children}</div> : null),
      DialogContent: ({ children, ...props }: { children: ReactNode; [k: string]: unknown }) => (
        <div
          data-testid='dialog-content'
          {...props}
        >
          {children}
        </div>
      ),
      DialogDescription: ({ children, className }: { children: ReactNode; className?: string }) => (
        <p className={className}>{children}</p>
      ),
      DialogHeader: ({ children }: { children: ReactNode }) => <div>{children}</div>,
      DialogTitle: ({ children }: { children: ReactNode }) => <h2>{children}</h2>,
    }) as unknown as typeof import('@/components/ui/dialog'),
)

vi.mock(
  import('@/components/ui/checkbox'),
  () =>
    ({
      Checkbox: ({
        id,
        checked,
        disabled,
        onCheckedChange,
      }: {
        id?: string
        checked?: boolean
        disabled?: boolean
        onCheckedChange?: (v: boolean) => void
      }) => (
        <input
          type='checkbox'
          id={id}
          checked={checked}
          disabled={disabled}
          onChange={e => onCheckedChange?.(e.target.checked)}
        />
      ),
    }) as unknown as typeof import('@/components/ui/checkbox'),
)

vi.mock(
  import('sonner'),
  () => ({ toast: { error: vi.fn<VitestLooseMock>() } }) as unknown as typeof import('sonner'),
)

import { AddToListMenuItem } from '../add-to-list-menu-item'

const emptyContaining = { list_ids: [] }
const oneList = {
  results: [{ __entity_type: 'list' as const, id: 'list-1' }],
  lists: {
    'list-1': {
      __entity_type: 'list' as const,
      id: 'list-1',
      owner_user_id: 'user-1',
      name: 'Favourites',
      description: null,
      visibility: 'private' as const,
      created_at: '2025-01-01T00:00:00Z',
      updated_at: '2025-01-01T00:00:00Z',
      removed_at: null,
    },
  },
  page_info: { has_next_page: false },
}

describe('AddToListMenuItem', () => {
  beforeEach(() => {
    mockGetListsContaining.mockReset()
    mockSearchMyLists.mockReset()
    mockAddListRssFeedItem.mockReset()
    mockAddListPost.mockReset()
    mockGetListsContaining.mockResolvedValue(emptyContaining)
    mockSearchMyLists.mockResolvedValue({
      results: [],
      lists: {},
      page_info: { has_next_page: false },
    })
  })

  it('renders the menu item with data-pw', () => {
    renderMenuItem(
      <AddToListMenuItem
        itemType='rss_feed_item'
        entityId='item-1'
      />,
    )
    expect(document.querySelector('[data-pw="add-to-list-menu-item"]')).not.toBeNull()
  })

  it('opens dialog on click', async () => {
    renderMenuItem(
      <AddToListMenuItem
        itemType='rss_feed_item'
        entityId='item-1'
      />,
    )
    fireEvent.click(screen.getByTestId('dropdown-menu-item'))
    expect(screen.getByTestId('dialog')).toBeInTheDocument()
    expect(document.querySelector('[data-pw="add-to-list-dialog"]')).not.toBeNull()
  })

  it('renders a screen-reader description for the dialog - post', async () => {
    renderMenuItem(
      <AddToListMenuItem
        itemType='post'
        entityId='post-1'
      />,
    )
    fireEvent.click(screen.getByTestId('dropdown-menu-item'))
    expect(screen.getByText('Choose which of your lists include this post.')).toBeInTheDocument()
  })

  it('renders a screen-reader description for the dialog - feed item', async () => {
    renderMenuItem(
      <AddToListMenuItem
        itemType='rss_feed_item'
        entityId='item-1'
      />,
    )
    fireEvent.click(screen.getByTestId('dropdown-menu-item'))
    expect(
      screen.getByText('Choose which of your lists include this feed item.'),
    ).toBeInTheDocument()
  })

  it('keeps a checked list when translations change without fetching again', async () => {
    mockSearchMyLists.mockResolvedValue(oneList)
    mergeMessages('es', await loadJsonMessages('es'))
    const menu = (
      <MenuDialogHost>
        <AddToListMenuItem
          itemType='post'
          entityId='post-1'
        />
      </MenuDialogHost>
    )
    const { rerender } = render(<LocaleProvider locale='en'>{menu}</LocaleProvider>)
    fireEvent.click(screen.getByTestId('dropdown-menu-item'))
    fireEvent.click(await screen.findByRole('checkbox'))
    await waitFor(() => expect(screen.getByRole('checkbox')).toBeChecked())

    rerender(<LocaleProvider locale='es'>{menu}</LocaleProvider>)
    expect(screen.queryByText('Choose which of your lists include this post.')).toBeNull()
    expect(screen.getByRole('checkbox')).toBeChecked()
    expect(mockGetListsContaining).toHaveBeenCalledTimes(1)
    expect(mockSearchMyLists).toHaveBeenCalledTimes(1)
  })

  it('shows list names with checkboxes after loading', async () => {
    mockSearchMyLists.mockResolvedValue(oneList)
    mockGetListsContaining.mockResolvedValue({ list_ids: [] })
    renderMenuItem(
      <AddToListMenuItem
        itemType='rss_feed_item'
        entityId='item-1'
      />,
    )
    fireEvent.click(screen.getByTestId('dropdown-menu-item'))
    await waitFor(() => screen.getByText('Favourites'))
    expect(screen.getByLabelText('Favourites')).toBeInTheDocument()
  })

  it('renders checked state for lists that already contain the item', async () => {
    mockSearchMyLists.mockResolvedValue(oneList)
    mockGetListsContaining.mockResolvedValue({ list_ids: ['list-1'] })
    renderMenuItem(
      <AddToListMenuItem
        itemType='rss_feed_item'
        entityId='item-1'
      />,
    )
    fireEvent.click(screen.getByTestId('dropdown-menu-item'))
    await waitFor(() => screen.getByText('Favourites'))
    const checkbox = screen.getByRole('checkbox') as HTMLInputElement
    expect(checkbox.checked).toBe(true)
  })

  it('calls addListRssFeedItem when checking a list', async () => {
    mockSearchMyLists.mockResolvedValue(oneList)
    mockGetListsContaining.mockResolvedValue({ list_ids: [] })
    mockAddListRssFeedItem.mockResolvedValue(undefined)
    renderMenuItem(
      <AddToListMenuItem
        itemType='rss_feed_item'
        entityId='item-1'
      />,
    )
    fireEvent.click(screen.getByTestId('dropdown-menu-item'))
    await waitFor(() => screen.getByText('Favourites'))
    fireEvent.click(screen.getByRole('checkbox'))
    await waitFor(() => expect(mockAddListRssFeedItem).toHaveBeenCalledWith('list-1', 'item-1'))
  })

  it('calls addListPost for post item type', async () => {
    mockSearchMyLists.mockResolvedValue(oneList)
    mockGetListsContaining.mockResolvedValue({ list_ids: [] })
    mockAddListPost.mockResolvedValue(undefined)
    renderMenuItem(
      <AddToListMenuItem
        itemType='post'
        entityId='post-1'
      />,
    )
    fireEvent.click(screen.getByTestId('dropdown-menu-item'))
    await waitFor(() => screen.getByText('Favourites'))
    fireEvent.click(screen.getByRole('checkbox'))
    await waitFor(() => expect(mockAddListPost).toHaveBeenCalledWith('list-1', 'post-1'))
  })

  it('shows empty state when user has no lists', async () => {
    renderMenuItem(
      <AddToListMenuItem
        itemType='rss_feed_item'
        entityId='item-1'
      />,
    )
    fireEvent.click(screen.getByTestId('dropdown-menu-item'))
    await waitFor(() => expect(screen.getByText(/no lists yet/i)).toBeInTheDocument())
  })
})
