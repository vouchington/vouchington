import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { ApiError } from '@vouchington/api-client'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { IntegrityPenaltiesClient } from '../integrity-penalties-client'
import type { IntegrityPenaltyRecord, IntegrityPenaltyStatus } from '../use-integrity-penalties'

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

const getById = vi.fn<(id: string) => Promise<{ penalty: IntegrityPenaltyRecord }>>()
const revoke = vi.fn<(id: string) => Promise<{ penalty: IntegrityPenaltyRecord }>>()

function makePenalty(id: string, revokedAt: string | null = null): IntegrityPenaltyRecord {
  return {
    id,
    user_id: `user-${id}`,
    user_username: id,
    user_display_name: null,
    user_is_deleted: false,
    creator_username: null,
    creator_display_name: null,
    creator_is_deleted: null,
    revoker_username: null,
    revoker_display_name: null,
    revoker_is_deleted: null,
    source_flag_type: null,
    reason: 'mass_report_campaign',
    source_flag_id: `flag-${id}`,
    created_by_id: null,
    revoked_at: revokedAt,
    revoked_by_id: null,
    created_at: '2026-01-01T00:00:00.000Z',
  }
}

function renderPenalties(ids: string[], initialStatus: IntegrityPenaltyStatus = 'active') {
  render(
    <IntegrityPenaltiesClient
      endpoint='/api/v1/report-integrity/penalties'
      flagsPath='/report-integrity/flags'
      penaltiesPath='/report-integrity/penalties'
      initialData={{
        results: ids.map(id => makePenalty(id)),
        page_info: { has_next_page: false, end_cursor: null, start_cursor: null },
      }}
      initialStatus={initialStatus}
      getById={getById}
      revoke={revoke}
    />,
  )
}

function rowOf(id: string) {
  const row = document.querySelector<HTMLElement>(`[data-integrity-penalty-id="${id}"]`)
  if (!row) throw new Error(`No row for ${id}`)
  return row
}

function press(id: string, name: string) {
  const button = within(rowOf(id)).getByRole('button', { name })
  button.focus()
  fireEvent.click(button)
}

/** Browsers move the focus to the page when the focused button is disabled. jsdom does not. */
function dropFocusFromDisabledButton() {
  if (document.activeElement?.matches(':disabled')) (document.activeElement as HTMLElement).blur()
}

async function confirmRevoke(id: string) {
  press(id, 'Revoke')
  await act(async () => {
    press(id, 'Confirm revoke')
  })
  dropFocusFromDisabledButton()
}

describe('IntegrityPenaltiesClient focus', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('stays on the button that asks for the confirmation', () => {
    renderPenalties(['ada'])
    press('ada', 'Revoke')
    expect(screen.getByRole('button', { name: 'Confirm revoke' })).toHaveFocus()
  })

  it('moves to the next row when the revoked row goes', async () => {
    revoke.mockResolvedValue({ penalty: makePenalty('ada', '2026-01-02T00:00:00.000Z') })
    renderPenalties(['ada', 'ben'])
    await confirmRevoke('ada')
    await waitFor(() =>
      expect(within(rowOf('ben')).getByRole('button', { name: 'Revoke' })).toHaveFocus(),
    )
  })

  it('stops at the next row, not on its button, when that button would revoke at once', async () => {
    revoke.mockResolvedValue({ penalty: makePenalty('ada', '2026-01-02T00:00:00.000Z') })
    renderPenalties(['ada', 'ben'])
    press('ben', 'Revoke')
    await confirmRevoke('ada')
    await waitFor(() => expect(rowOf('ben')).toHaveFocus())
  })

  it('moves to the empty message after the last row', async () => {
    revoke.mockResolvedValue({ penalty: makePenalty('ada', '2026-01-02T00:00:00.000Z') })
    renderPenalties(['ada'])
    await confirmRevoke('ada')
    await waitFor(() => expect(document.querySelector('[data-focus-fallback]')).toHaveFocus())
  })

  it('moves to the row when only the button goes', async () => {
    revoke.mockResolvedValue({ penalty: makePenalty('ada', '2026-01-02T00:00:00.000Z') })
    renderPenalties(['ada', 'ben'], 'all')
    await confirmRevoke('ada')
    await waitFor(() => expect(rowOf('ada')).toHaveFocus())
  })

  it('returns to the button when the request fails', async () => {
    let fail: (error: Error) => void = () => undefined
    revoke.mockReturnValue(
      new Promise((_resolve, reject) => {
        fail = reject
      }),
    )
    renderPenalties(['ada', 'ben'])
    await confirmRevoke('ada')
    expect(document.body).toHaveFocus()
    await act(async () => fail(new ApiError('No', 403)))
    await waitFor(() =>
      expect(within(rowOf('ada')).getByRole('button', { name: 'Revoke' })).toHaveFocus(),
    )
  })

  it('moves to Reload result when the result is unknown, and on from it once it is known', async () => {
    revoke.mockRejectedValue(new Error('offline'))
    let failRead: (error: Error) => void = () => undefined
    getById.mockReturnValueOnce(
      new Promise((_resolve, reject) => {
        failRead = reject
      }),
    )
    renderPenalties(['ada', 'ben'])
    await confirmRevoke('ada')
    expect(document.body).toHaveFocus()
    await act(async () => failRead(new Error('offline')))
    await waitFor(() =>
      expect(within(rowOf('ada')).getByRole('button', { name: 'Reload result' })).toHaveFocus(),
    )
    getById.mockResolvedValue({ penalty: makePenalty('ada', '2026-01-02T00:00:00.000Z') })
    await act(async () => press('ada', 'Reload result'))
    await waitFor(() =>
      expect(within(rowOf('ben')).getByRole('button', { name: 'Revoke' })).toHaveFocus(),
    )
  })
})
