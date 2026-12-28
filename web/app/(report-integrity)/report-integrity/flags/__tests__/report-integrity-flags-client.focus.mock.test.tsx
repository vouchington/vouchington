import '@/test-helpers/app/report-integrity/report-integrity-select.mock-support'
import { act, fireEvent, render, waitFor, within } from '@testing-library/react'
import { ApiError } from '@vouchington/api-client'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  applyReportAbusePenalty,
  resolveReportIntegrityFlag,
} from '@/lib/api/client/report-integrity'
import type { ReportIntegrityFlag, StatusFilter } from '@/types/report-integrity'
import { ReportIntegrityFlagsClient } from '../report-integrity-flags-client'

vi.mock(
  import('next/navigation'),
  () =>
    ({
      useRouter: () => ({
        replace: vi.fn<VitestLooseMock>(),
        refresh: vi.fn<VitestLooseMock>(),
      }),
    }) as unknown as typeof import('next/navigation'),
)

vi.mock(import('@/lib/api/client/report-integrity'), () => ({
  resolveReportIntegrityFlag: vi.fn<VitestLooseMock>(),
  applyReportAbusePenalty: vi.fn<VitestLooseMock>(),
}))

const resolveFlag = vi.mocked(resolveReportIntegrityFlag)
const penalize = vi.mocked(applyReportAbusePenalty)

function makeFlag(id: string, overrides: Partial<ReportIntegrityFlag> = {}): ReportIntegrityFlag {
  return {
    id,
    post_id: null,
    reported_user_id: null,
    hostname_id: null,
    hostname: null,
    rss_feed_item_id: null,
    flag_type: 'mass_report_suspected',
    entity_label: 'Target',
    resolver_username: null,
    resolver_display_name: null,
    resolver_is_deleted: null,
    reported_username: null,
    reporter_count: 5,
    new_account_reporter_percent: 0.4,
    details: {},
    resolved_at: null,
    resolved_by_id: null,
    resolution: null,
    created_at: '2026-01-01T00:00:00Z',
    ...overrides,
  }
}

const RESOLVED = { resolved_at: '2026-01-02T00:00:00Z' }

function renderFlags(ids: string[], initialStatus: StatusFilter = 'pending') {
  render(
    <ReportIntegrityFlagsClient
      initialData={{
        results: ids.map(id => makeFlag(id)),
        page_info: { has_next_page: false, end_cursor: null, start_cursor: null },
      }}
      initialStatus={initialStatus}
    />,
  )
}

function rowOf(id: string) {
  const row = document.querySelector<HTMLElement>(`[data-report-integrity-flag-id="${id}"]`)
  if (!row) throw new Error(`No row for ${id}`)
  return row
}

async function press(id: string, name: string) {
  const button = within(rowOf(id)).getByRole('button', { name })
  await act(async () => {
    button.focus()
    fireEvent.click(button)
  })
}

async function resolve(id: string) {
  await press(id, 'set resolved')
  await press(id, 'Resolve')
}

async function penalizeReporters(id: string) {
  await press(id, 'Penalize reporters')
  await press(id, 'Confirm?')
}

describe('ReportIntegrityFlagsClient focus', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('moves to the next row when the resolved row goes', async () => {
    resolveFlag.mockResolvedValue({
      flag: makeFlag('one', { ...RESOLVED, resolution: 'dismissed' }),
    })
    renderFlags(['one', 'two'])
    await resolve('one')
    await waitFor(() => expect(rowOf('two').contains(document.activeElement)).toBe(true))
  })

  it('moves to the empty message after the last row', async () => {
    penalize.mockResolvedValue({
      flag: makeFlag('one', { ...RESOLVED, resolution: 'penalized' }),
      penalized_user_count: 2,
    })
    renderFlags(['one'])
    await penalizeReporters('one')
    await waitFor(() => expect(document.querySelector('[data-focus-fallback]')).toHaveFocus())
  })

  it('moves to the row when only its buttons go', async () => {
    penalize.mockResolvedValue({
      flag: makeFlag('one', { ...RESOLVED, resolution: 'penalized' }),
      penalized_user_count: 2,
    })
    renderFlags(['one', 'two'], 'all')
    await penalizeReporters('one')
    await waitFor(() => expect(rowOf('one')).toHaveFocus())
  })

  it('returns to the pressed button when the request fails', async () => {
    let fail: (error: Error) => void = () => undefined
    penalize.mockReturnValue(
      new Promise((_resolve, reject) => {
        fail = reject
      }),
    )
    renderFlags(['one'])
    await penalizeReporters('one')
    // Browsers move the focus to the page when the focused button is disabled. jsdom does not.
    ;(document.activeElement as HTMLElement).blur()
    await act(async () => fail(new ApiError('No', 403)))
    await waitFor(() =>
      expect(
        within(rowOf('one')).getByRole('button', { name: 'Penalize reporters' }),
      ).toHaveFocus(),
    )
  })
})
