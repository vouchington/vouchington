import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { makeCopyrightStaffQueueItem } from '@/test-helpers/api-responses/copyright'
import type { CopyrightStaffQueueItem } from '@/types/copyright-notices'
import { recordCopyrightTerritorialAcknowledgmentFailure } from '@/lib/api/client/copyright-territorial-decisions'
import {
  listCopyrightTerritorialClaimants,
  listCopyrightTerritorialComplaints,
  listCopyrightTerritorialPosters,
} from '@/lib/api/client/copyright-territorial-redress'
import { CopyrightStaffTerritorial } from './copyright-staff-territorial'

vi.mock(import('@/lib/api/client/copyright-territorial-decisions'), () => ({
  recordCopyrightTerritorialAcknowledgmentFailure:
    vi.fn<typeof recordCopyrightTerritorialAcknowledgmentFailure>(),
}))
vi.mock(import('@/lib/api/client/copyright-territorial-redress'), () => ({
  listCopyrightTerritorialComplaints: vi.fn<typeof listCopyrightTerritorialComplaints>(),
  listCopyrightTerritorialClaimants: vi.fn<typeof listCopyrightTerritorialClaimants>(),
  listCopyrightTerritorialPosters: vi.fn<typeof listCopyrightTerritorialPosters>(),
}))
vi.mock(import('./copyright-staff-territorial-decision'), () => ({
  CopyrightStaffTerritorialDecision: () => <div>Territorial decision form</div>,
}))

const mockRecordFailure = vi.mocked(recordCopyrightTerritorialAcknowledgmentFailure)
const mockPosters = vi.mocked(listCopyrightTerritorialPosters)
const mockClaimants = vi.mocked(listCopyrightTerritorialClaimants)
const mockComplaints = vi.mocked(listCopyrightTerritorialComplaints)
const noMorePages = { has_next_page: false, start_cursor: null, end_cursor: null }

function makeItem(
  acknowledgment: NonNullable<CopyrightStaffQueueItem['territorial']>['acknowledgment'],
  jurisdiction: 'eu_dsa' | 'uk' = 'eu_dsa',
) {
  return makeCopyrightStaffQueueItem({
    id: 'notice-1',
    jurisdiction,
    claimant: {
      user_id: null,
      display_name: 'Mara Example',
      contact: 'Mara, 1 Main Street',
      misuse: null,
    },
    work_description: 'An original photograph.',
    territorial: {
      notifier: { name: 'Mara Example', email: 'mara@example.test' },
      hosted_use_url: 'https://voucha.ai/discussion/park-photo',
      grounds: 'The post uses the photograph without permission.',
      acknowledgment,
      decision: null,
      reopened_at: null,
      complaint_count: 2,
      dispute_settlement_count: 1,
    },
  })
}

const openAcknowledgment = {
  attempt_count: 1,
  last_attempt_at: '2026-09-01T09:00:00Z',
  acknowledged_at: null,
  exhausted_at: null,
  escalated: false,
}

describe('CopyrightStaffTerritorial', () => {
  afterEach(() => vi.clearAllMocks())

  it('shows notice facts and lets staff record an acknowledgment failure', async () => {
    render(
      <CopyrightStaffTerritorial
        item={makeItem(openAcknowledgment)}
        onReview={action => {
          void action()
        }}
        pending={false}
      />,
    )
    expect(screen.getByText('mara@example.test')).toBeVisible()
    expect(screen.getByText('The post uses the photograph without permission.')).toBeVisible()
    expect(
      screen.getByRole('link', { name: 'https://voucha.ai/discussion/park-photo' }),
    ).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Record failed acknowledgment' }))
    await waitFor(() => expect(mockRecordFailure).toHaveBeenCalledWith('eu_dsa', 'notice-1'))
  })

  it('does not offer another failure after acknowledgment is terminal', () => {
    render(
      <CopyrightStaffTerritorial
        item={makeItem({
          attempt_count: 3,
          last_attempt_at: '2026-09-01T09:00:00Z',
          acknowledged_at: null,
          exhausted_at: '2026-09-01T10:00:00Z',
          escalated: true,
        })}
        onReview={action => {
          void action()
        }}
        pending={false}
      />,
    )
    expect(screen.queryByRole('button', { name: 'Record failed acknowledgment' })).toBeNull()
    expect(screen.getByText(/attempts are exhausted/)).toBeVisible()
  })

  it('counts the collections and loads them in a dialog only when staff open the details', async () => {
    mockPosters.mockResolvedValue({
      copyright_territorial_posters: [
        {
          target_id: 'target-1',
          user_id: 'poster-1',
          informed_at: '2026-09-01T10:00:00Z',
          state: 'sent',
        },
      ],
      page_info: noMorePages,
    })
    mockClaimants.mockResolvedValue({ copyright_territorial_claimants: [], page_info: noMorePages })
    mockComplaints.mockResolvedValue({
      copyright_territorial_complaints: [],
      page_info: noMorePages,
    })
    render(
      <CopyrightStaffTerritorial
        item={makeItem(openAcknowledgment, 'uk')}
        onReview={action => {
          void action()
        }}
        pending={false}
      />,
    )
    expect(screen.getByText('2 complaints.')).toBeVisible()
    expect(mockPosters).not.toHaveBeenCalled()
    expect(mockClaimants).not.toHaveBeenCalled()
    fireEvent.click(
      screen.getByRole('button', { name: 'View deliveries, complaints and settlements' }),
    )
    expect(await screen.findByText(/Poster 1: sent/)).toBeVisible()
    expect(mockPosters).toHaveBeenCalledWith('notice-1')
    expect(mockClaimants).toHaveBeenCalledWith('notice-1')
    expect(mockComplaints).toHaveBeenCalledWith('notice-1')
  })

  it('reports a case whose details could not be loaded', async () => {
    mockPosters.mockRejectedValue(new Error('Request failed'))
    mockClaimants.mockResolvedValue({ copyright_territorial_claimants: [], page_info: noMorePages })
    mockComplaints.mockResolvedValue({
      copyright_territorial_complaints: [],
      page_info: noMorePages,
    })
    render(
      <CopyrightStaffTerritorial
        item={makeItem(openAcknowledgment, 'uk')}
        onReview={action => {
          void action()
        }}
        pending={false}
      />,
    )
    fireEvent.click(
      screen.getByRole('button', { name: 'View deliveries, complaints and settlements' }),
    )
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The case details could not be loaded.',
    )
  })

  it.each([
    ['no_action', 'Current decision: No action'],
    ['restrict', 'Current decision: Restrict'],
    ['unexpected_outcome' as 'restrict', 'Current decision: Other outcome'],
  ] as const)(
    'renders a human label for territorial decision outcome=%s without raw codes',
    (outcome, expected) => {
      const base = makeItem(openAcknowledgment, 'eu_dsa')
      const itemWithDecision: CopyrightStaffQueueItem = {
        ...base,
        territorial: {
          ...base.territorial!,
          decision: {
            id: 'decision-1',
            outcome,
            decided_at: '2026-09-02T10:00:00Z',
            rationale: 'Reviewed.',
            public_explanation: 'Reviewed.',
          },
        },
      }
      const { container } = render(
        <CopyrightStaffTerritorial
          item={itemWithDecision}
          onReview={action => {
            void action()
          }}
          pending={false}
        />,
      )
      expect(screen.getByRole('heading', { name: expected })).toBeVisible()
      expect(container).not.toHaveTextContent(`Current decision: ${outcome}`)
    },
  )

  it('wraps long URLs, grounds, decision text, and details button for narrow viewports', () => {
    const base = makeItem(openAcknowledgment, 'eu_dsa')
    const item = {
      ...base,
      territorial: {
        ...base.territorial!,
        decision: {
          id: 'decision-1',
          outcome: 'restrict' as const,
          decided_at: '2026-09-02T09:00:00Z',
          rationale:
            'Internal rationale with https://voucha.ai/discussion/019f0000-0000-7000-8000-000000000001',
          public_explanation:
            'Public explanation with https://voucha.ai/discussion/019f0000-0000-7000-8000-000000000001',
        },
      },
    }
    render(
      <CopyrightStaffTerritorial
        item={item}
        onReview={action => {
          void action()
        }}
        pending={false}
      />,
    )
    expect(
      screen.getByRole('link', { name: 'https://voucha.ai/discussion/park-photo' }),
    ).toHaveClass('break-all')
    expect(screen.getByText('The post uses the photograph without permission.')).toHaveClass(
      'whitespace-pre-wrap',
      '[overflow-wrap:anywhere]',
    )
    expect(screen.getByText(/Internal rationale with/)).toHaveClass('[overflow-wrap:anywhere]')
    expect(screen.getByText(/Public explanation with/)).toHaveClass('[overflow-wrap:anywhere]')
    expect(
      screen.getByRole('button', { name: 'View deliveries, complaints and settlements' }),
    ).toHaveClass('whitespace-normal')
  })
})
