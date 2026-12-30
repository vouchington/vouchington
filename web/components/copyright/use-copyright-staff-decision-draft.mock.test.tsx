import '@/test-helpers/next-navigation.mock-support'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { resolveCopyrightNoticeTargets } from '@/lib/api/client/copyright-notice-targets'
import { listCopyrightReviewQueue } from '@/lib/api/client/copyright-notices'
import { decideCopyrightTerritorialNotice } from '@/lib/api/client/copyright-territorial-decisions'
import { makeCopyrightStaffQueueItem } from '@/test-helpers/api-responses/copyright'
import { setupInfiniteScrollObserverHarness } from '@/test-helpers/infinite-scroll-observer-harness'
import type { CopyrightStaffQueueItem } from '@/types/copyright-notices'
import { CopyrightStaffQueue } from './copyright-staff-queue'

vi.mock(import('@/lib/api/client/copyright-notices'), () => ({
  listCopyrightReviewQueue: vi.fn<typeof listCopyrightReviewQueue>(),
}))

vi.mock(import('@/lib/api/client/copyright-territorial-decisions'), async importOriginal => ({
  ...(await importOriginal()),
  decideCopyrightTerritorialNotice: vi.fn<typeof decideCopyrightTerritorialNotice>(),
}))

vi.mock(import('@/lib/api/client/copyright-notice-targets'), async importOriginal => ({
  ...(await importOriginal()),
  resolveCopyrightNoticeTargets: vi.fn<typeof resolveCopyrightNoticeTargets>(),
}))

const mockList = vi.mocked(listCopyrightReviewQueue)

describe('staff territorial decision drafts', () => {
  const observer = setupInfiniteScrollObserverHarness()

  beforeEach(() => {
    mockList.mockReset()
    vi.mocked(decideCopyrightTerritorialNotice).mockReset()
  })

  it.each([true, false])(
    'restores only an unsent off-page decision (cleared: %s)',
    async cleared => {
      const first = makeEuNotice('submitted')
      const last = makeEuNotice('displaced')
      const firstPage = { has_next_page: true, start_cursor: 'first', end_cursor: 'next' }
      vi.mocked(decideCopyrightTerritorialNotice).mockResolvedValueOnce(undefined)
      mockList
        .mockResolvedValueOnce({
          copyright_notices: [makeEuNotice('urgent'), first],
          page_info: firstPage,
        })
        .mockResolvedValueOnce({
          copyright_notices: [last],
          page_info: { has_next_page: false, start_cursor: 'last', end_cursor: 'last' },
        })
      render(
        <CopyrightStaffQueue data={{ copyright_notices: [first, last], page_info: firstPage }} />,
      )
      const rationales = () => screen.getAllByLabelText('Internal rationale')
      const explanations = () => screen.getAllByLabelText(/Why we decided this/)
      fireEvent.change(rationales()[1]!, { target: { value: 'Private review' } })
      fireEvent.change(explanations()[1]!, { target: { value: 'Public explanation' } })
      const url = 'https://voucha.ai/discussion/another-photo'
      vi.mocked(resolveCopyrightNoticeTargets).mockResolvedValueOnce([
        {
          surface: 'post-image',
          post_id: 'post-1',
          image_id: 'image-1',
          target_url: url,
          order_index: 0,
          caption: 'Garden photo',
        },
        {
          surface: 'post-image',
          post_id: 'post-1',
          image_id: 'image-2',
          target_url: url,
          order_index: 1,
          caption: 'Fountain photo',
        },
      ])
      fireEvent.click(screen.getAllByRole('radio', { name: 'Restrict' })[1]!)
      fireEvent.change(screen.getByLabelText('Hosted use URL'), { target: { value: url } })
      fireEvent.click(screen.getByRole('button', { name: 'Find hosted material' }))
      fireEvent.click(await screen.findByRole('checkbox', { name: /Garden photo/ }))
      if (cleared) {
        fireEvent.click(screen.getAllByRole('radio', { name: 'No action' })[1]!)
        fireEvent.change(rationales()[1]!, { target: { value: '' } })
        fireEvent.change(explanations()[1]!, { target: { value: '' } })
      }
      const displaced = rationales()[1]!
      fireEvent.change(rationales()[0]!, { target: { value: 'Submitted review' } })
      fireEvent.change(explanations()[0]!, { target: { value: 'Submitted explanation' } })
      fireEvent.click(screen.getAllByRole('button', { name: 'Record decision' })[0]!)
      await waitFor(() => expect(displaced).not.toBeInTheDocument())
      expect(decideCopyrightTerritorialNotice).toHaveBeenCalledWith('eu_dsa', first.id, {
        outcome: 'no_action',
        text: 'Submitted review',
        publicExplanation: 'Submitted explanation',
      })
      expect(rationales()).toHaveLength(2)
      await act(async () => {
        observer.flushRaf()
        observer.triggerScroll()
        observer.triggerIntersection(true)
      })
      await waitFor(() => expect(rationales()).toHaveLength(3))
      expect(mockList).toHaveBeenLastCalledWith({ after: 'next' })
      expect(rationales().map(field => field.getAttribute('id'))).toEqual([
        'territorial-rationale-urgent',
        'territorial-rationale-submitted',
        'territorial-rationale-displaced',
      ])
      for (const field of [...rationales().slice(0, 2), ...explanations().slice(0, 2)]) {
        expect(field).toHaveValue('')
      }
      expect(rationales()[2]).toHaveValue(cleared ? '' : 'Private review')
      expect(explanations()[2]).toHaveValue(cleared ? '' : 'Public explanation')
      expect(screen.queryAllByDisplayValue(url)).toHaveLength(cleared ? 0 : 1)
      expect(
        screen.queryAllByRole('checkbox', { name: /Fountain photo/, checked: false }),
      ).toHaveLength(cleared ? 0 : 1)
      expect(
        screen.queryAllByRole('checkbox', { name: /Garden photo/, checked: true }),
      ).toHaveLength(cleared ? 0 : 1)
    },
  )
})

function makeEuNotice(id: string): CopyrightStaffQueueItem {
  return {
    ...makeCopyrightStaffQueueItem(),
    id,
    jurisdiction: 'eu_dsa',
    reasons: ['territorial_notice_review'],
    territorial: {
      hosted_use_url: 'https://voucha.ai/discussion/garden-photo',
      grounds: 'The post reproduces the photograph.',
      notifier: { name: 'Rights representative', email: 'rights@example.test' },
      acknowledgment: {
        attempt_count: 1,
        last_attempt_at: '2026-10-04T10:00:00Z',
        acknowledged_at: '2026-10-04T10:01:00Z',
        exhausted_at: null,
        escalated: false,
      },
      decision: null,
      reopened_at: null,
      complaint_count: 0,
      dispute_settlement_count: 0,
    },
  }
}
