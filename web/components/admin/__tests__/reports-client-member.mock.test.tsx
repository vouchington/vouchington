import '@/test-helpers/i18n/mock-json-messages'
import { isValidElement, type ReactNode } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createNavMock, navMockModule } from '@/test-helpers/next-navigation-mock'
import { UiLocaleProvider } from '@/lib/i18n/ui-locale-provider'
import { mergeMessages } from '@/lib/i18n/use-translations'
import { esMessages } from '@ts-shared/test-helpers/locale-catalogs.mts'
import type { MemberModerationReport } from '@/lib/api/client/reports'

const mockNav = createNavMock()

vi.mock(
  import('next/navigation'),
  () => navMockModule as unknown as typeof import('next/navigation'),
)

function findTriggerProps(
  children: ReactNode,
): { 'aria-label'?: string; 'data-pw'?: string } | undefined {
  const nodes = Array.isArray(children) ? children : [children]
  for (const child of nodes) {
    if (!isValidElement(child)) continue
    const props = child.props as {
      'aria-label'?: string
      'data-pw'?: string
      children?: ReactNode
    }
    if (props['data-pw']?.endsWith('-trigger')) return props
    const nested = findTriggerProps(props.children)
    if (nested) return nested
  }
  return undefined
}

vi.mock(
  import('@/components/ui/select'),
  () =>
    ({
      Select: (props: {
        children: ReactNode
        onValueChange: (value: string) => void
        value: string
      }) => {
        const triggerProps = findTriggerProps(props.children)
        return (
          <select
            aria-label={triggerProps?.['aria-label']}
            data-pw={triggerProps?.['data-pw']}
            value={props.value}
            onChange={event => props.onValueChange(event.currentTarget.value)}
          >
            {props.children}
          </select>
        )
      },
      SelectContent: ({ children }: { children: ReactNode }) => children,
      SelectItem: ({ children, value }: { children: ReactNode; value: string }) => (
        <option value={value}>{children}</option>
      ),
      SelectTrigger: () => null,
      SelectValue: () => null,
    }) as unknown as typeof import('@/components/ui/select'),
)

import { ReportsClient } from '../reports-client'

function makeMemberReport(overrides: Partial<MemberModerationReport> = {}): MemberModerationReport {
  return {
    id: 'report-1',
    case_id: 'case-1',
    created_at: '2026-06-01T12:00:00.000Z',
    reviewed_at: '2026-06-02T12:00:00.000Z',
    entity_type: 'post',
    entity_id: 'post-1',
    target_label: 'Removed community post title',
    target_content: {
      kind: 'post',
      text: 'Removed community post title',
      declared_language: null,
      lingua_rs_detected_language: null,
    },
    target_path: null,
    target_available: true,
    reason: 'spam',
    status: 'reviewed',
    report_count: 1,
    post_moderation_context: null,
    ...overrides,
  }
}

describe('ReportsClient (member view)', () => {
  beforeEach(() => {
    mockNav.reset()
  })

  afterEach(() => {
    vi.clearAllMocks()
  })

  it('renders resolved report outcomes with post title and a status filter control', () => {
    const { container } = render(
      <ReportsClient
        viewerTier='member'
        statusFilter='all'
        sortOrder='created_at_desc'
        data={{
          results: [
            makeMemberReport({
              id: 'r-1',
              status: 'pending',
              target_label: 'Pending post',
              target_content: {
                kind: 'post',
                text: 'Pending post',
                declared_language: null,
                lingua_rs_detected_language: null,
              },
            }),
            makeMemberReport({
              id: 'r-2',
              status: 'reviewed',
              target_label: 'Removed community post title',
              target_content: {
                kind: 'post',
                text: 'Removed community post title',
                declared_language: null,
                lingua_rs_detected_language: null,
              },
              target_path: null,
            }),
            makeMemberReport({
              id: 'r-3',
              status: 'dismissed',
              target_label: 'Dismissed post',
              target_content: {
                kind: 'post',
                text: 'Dismissed post',
                declared_language: null,
                lingua_rs_detected_language: null,
              },
            }),
          ],
          page_info: {
            has_next_page: false,
            has_previous_page: false,
            start_cursor: null,
            end_cursor: null,
          },
        }}
      />,
    )

    expect(screen.getByText('Removed community post title')).toBeVisible()
    expect(screen.getByLabelText('Filter reports by status')).toHaveValue('all')
    const rows = container.querySelectorAll('[data-pw="member-report-row"]')
    expect(rows).toHaveLength(3)
    expect(rows[0]!).toHaveTextContent('Pending')
    expect(rows[1]!).toHaveTextContent('Reviewed')
    expect(rows[2]!).toHaveTextContent('Dismissed')
  })

  it('shows the count, reasons and statuses in the language of the member', () => {
    mergeMessages('es', esMessages)
    const { container } = render(
      <UiLocaleProvider uiLocale='es'>
        <ReportsClient
          viewerTier='member'
          statusFilter='all'
          sortOrder='created_at_desc'
          data={{
            results: [
              makeMemberReport({ id: 'r-1', reason: 'harassment', status: 'pending' }),
              makeMemberReport({ id: 'r-2', reason: 'other', status: 'dismissed' }),
            ],
            page_info: {
              has_next_page: false,
              has_previous_page: false,
              start_cursor: null,
              end_cursor: null,
            },
          }}
        />
      </UiLocaleProvider>,
    )

    expect(screen.getByText('2 reportes')).toBeVisible()
    const rows = container.querySelectorAll('[data-pw="member-report-row"]')
    expect(rows[0]!).toHaveTextContent('Acoso')
    expect(rows[0]!).toHaveTextContent('Pendiente')
    expect(rows[1]!).toHaveTextContent('Otro')
    expect(rows[1]!).toHaveTextContent('Descartado')
  })

  it('updates the URL status filter on /my/reports and clears pagination cursors', () => {
    window.history.pushState({}, '', '/my/reports?sort=created_at_asc&after=cursor-1')
    render(
      <ReportsClient
        viewerTier='member'
        statusFilter='all'
        sortOrder='created_at_asc'
        data={{
          results: [],
          page_info: {
            has_next_page: false,
            has_previous_page: false,
            start_cursor: null,
            end_cursor: null,
          },
        }}
      />,
    )

    fireEvent.change(screen.getByLabelText('Filter reports by status'), {
      target: { value: 'reviewed' },
    })

    expect(mockNav.push).toHaveBeenCalledWith('/my/reports?sort=created_at_asc&status=reviewed', {
      scroll: false,
    })
  })

  it('removes the status query param when switching back to all', () => {
    window.history.pushState({}, '', '/my/reports?status=dismissed&before=cursor-2')
    render(
      <ReportsClient
        viewerTier='member'
        statusFilter='dismissed'
        sortOrder='created_at_desc'
        data={{
          results: [],
          page_info: {
            has_next_page: false,
            has_previous_page: false,
            start_cursor: null,
            end_cursor: null,
          },
        }}
      />,
    )

    expect(screen.getByText('No reports match this status.')).toBeVisible()

    fireEvent.change(screen.getByLabelText('Filter reports by status'), {
      target: { value: 'all' },
    })

    expect(mockNav.push).toHaveBeenCalledWith('/my/reports', { scroll: false })
  })
})
