import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { makeCopyrightStaffQueueItem } from '@/test-helpers/api-responses/copyright'
import { makeBusyUsStaffCase } from '@/test-helpers/api-responses/copyright-staff-case'
import type { CopyrightStaffQueueItem } from '@/types/copyright-notices'
import { CopyrightStaffQueue } from './copyright-staff-queue'

describe('CopyrightStaffQueue landmarks', () => {
  it('adds no landmark per case, because each case would repeat the same names', () => {
    const territorial: CopyrightStaffQueueItem['territorial'] = {
      notifier: { name: 'Mara Example', email: 'mara@example.test' },
      hosted_use_url: 'https://voucha.ai/discussion/park-photo',
      grounds: 'The post uses the photograph without permission.',
      acknowledgment: {
        attempt_count: 1,
        last_attempt_at: '2026-10-04T10:00:00Z',
        acknowledged_at: '2026-10-04T10:01:00Z',
        exhausted_at: null,
        escalated: false,
      },
      decision: {
        id: 'decision-1',
        outcome: 'no_action',
        rationale: 'No match.',
        public_explanation: 'We found no match.',
        decided_at: '2026-10-05T10:00:00Z',
      },
      reopened_at: null,
      complaint_count: 0,
      dispute_settlement_count: 0,
    }
    render(
      <CopyrightStaffQueue
        data={{
          copyright_notices: ['1', '2'].flatMap(id => [
            makeCopyrightStaffQueueItem({ id: `eu-${id}`, jurisdiction: 'eu_dsa', territorial }),
            { ...makeBusyUsStaffCase(), id: `us-${id}` },
          ]),
          page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
        }}
      />,
    )
    expect(screen.getAllByRole('group', { name: 'Current decision' })).toHaveLength(2)
    expect(screen.queryAllByRole('region')).toHaveLength(0)
  })
})
