import { renderMenuItem } from '@/test-helpers/render-menu-item'
import { mockLucideReact } from '@/test-helpers/lucide-icons'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { screen, fireEvent, act } from '@testing-library/react'
import type { ReactNode } from 'react'

vi.mock(
  import('@/lib/api/client/reports'),
  () =>
    ({
      submitReport: vi
        .fn<VitestLooseMock>()
        .mockResolvedValue({ report: { id: 'r1', status: 'pending' } }),
      MODERATION_REPORT_REASON_OPTIONS: [
        { value: 'spam', label: 'Spam' },
        { value: 'other', label: 'Other' },
      ],
    }) as unknown as typeof import('@/lib/api/client/reports'),
)

vi.mock(
  import('sonner'),
  () =>
    ({
      toast: { error: vi.fn<VitestLooseMock>(), success: vi.fn<VitestLooseMock>() },
    }) as unknown as typeof import('sonner'),
)

// next/dynamic in jsdom: resolve the lazy component synchronously
vi.mock(
  import('./report-dialog'),
  () =>
    ({
      ReportDialog: ({ open }: { open: boolean }) =>
        open ? <div data-testid='report-dialog'>Report dialog</div> : null,
    }) as unknown as typeof import('./report-dialog'),
)

vi.mock(import('lucide-react'), () =>
  mockLucideReact({
    Loader2: () => null,
    Flag: () => <svg data-testid='flag-icon' />,
    MoreHorizontal: () => <svg data-testid='more-horizontal-icon' />,
  }),
)

// Stub Radix DropdownMenu so it renders children inline without portals
vi.mock(
  import('@/components/ui/dropdown-menu'),
  () =>
    ({
      DropdownMenu: ({ children }: { children: ReactNode }) => <div>{children}</div>,
      DropdownMenuTrigger: ({ children }: { children: ReactNode; asChild?: boolean }) => (
        <div>{children}</div>
      ),
      DropdownMenuContent: ({ children }: { children: ReactNode }) => <div>{children}</div>,
      DropdownMenuItem: ({
        children,
        onSelect,
        disabled,
      }: {
        children: ReactNode
        onSelect?: (e: Event) => void
        disabled?: boolean
      }) => (
        <button
          type='button'
          role='menuitem'
          disabled={disabled}
          onClick={() => onSelect?.(new Event('select'))}
        >
          {children}
        </button>
      ),
    }) as unknown as typeof import('@/components/ui/dropdown-menu'),
)

import { ReportInlineButton, ReportMenuItem, ReportMenuKebab } from './report-menu-item'

describe('ReportMenuItem', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    sessionStorage.clear()
  })

  it('renders with "Report" label', () => {
    renderMenuItem(
      <ReportMenuItem
        entityType='post'
        entityId='post-1'
      />,
    )
    expect(screen.getByRole('menuitem', { name: /report/i })).toBeInTheDocument()
  })

  it('renders with flag icon', () => {
    renderMenuItem(
      <ReportMenuItem
        entityType='post'
        entityId='post-1'
      />,
    )
    expect(screen.getByTestId('flag-icon')).toBeInTheDocument()
  })

  it('clicking the menu item opens the dialog (sets open state)', () => {
    renderMenuItem(
      <ReportMenuItem
        entityType='post'
        entityId='post-1'
      />,
    )
    const item = screen.getByRole('menuitem')
    fireEvent.click(item)
    expect(screen.getByTestId('report-dialog')).toBeInTheDocument()
  })

  it('updates when a same-tab report event is dispatched', async () => {
    renderMenuItem(
      <ReportMenuItem
        entityType='post'
        entityId='post-1'
      />,
    )
    sessionStorage.setItem('report:guest:post:post-1', 'submitted')
    act(() => {
      window.dispatchEvent(
        new CustomEvent('voucha:report-submitted', { detail: { key: 'report:guest:post:post-1' } }),
      )
    })
    expect(screen.getByRole('menuitem', { name: /reported/i })).toBeInTheDocument()
  })

  it('shows "Reported" label when sessionStorage flag is set', () => {
    sessionStorage.setItem('report:guest:post:post-1', 'submitted')
    renderMenuItem(
      <ReportMenuItem
        entityType='post'
        entityId='post-1'
      />,
    )
    expect(screen.getByRole('menuitem', { name: /reported/i })).toBeInTheDocument()
  })
})

describe('ReportMenuKebab', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    sessionStorage.clear()
  })

  it('renders the MoreHorizontal trigger button with a report-specific name', () => {
    renderMenuItem(
      <ReportMenuKebab
        entityType='post'
        entityId='post-1'
      />,
    )
    expect(screen.getByRole('button', { name: /report actions/i })).toBeInTheDocument()
    expect(screen.getByTestId('more-horizontal-icon')).toBeInTheDocument()
  })

  it('renders a Report menu item inside', () => {
    renderMenuItem(
      <ReportMenuKebab
        entityType='comment'
        entityId='comment-1'
      />,
    )
    expect(screen.getByRole('menuitem', { name: /report/i })).toBeInTheDocument()
  })
})

describe('ReportInlineButton', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    sessionStorage.clear()
  })

  it('does not render for signed-out users', () => {
    renderMenuItem(
      <ReportInlineButton
        entityType='post'
        entityId='post-1'
        isAuthenticated={false}
      />,
    )
    expect(screen.queryByRole('button', { name: /report/i })).toBeNull()
  })

  it('renders for signed-in users', () => {
    renderMenuItem(
      <ReportInlineButton
        entityType='post'
        entityId='post-1'
        isAuthenticated
      />,
    )
    expect(screen.getByRole('button', { name: /report/i })).toContainElement(
      screen.getByTestId('flag-icon'),
    )
  })
})
