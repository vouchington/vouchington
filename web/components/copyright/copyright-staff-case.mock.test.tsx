import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { reviewCopyrightRestriction } from '@/lib/api/client/copyright-notices'
import { listCopyrightGuestCapabilities } from '@/lib/api/client/copyright-guest'
import { makeCopyrightStaffQueueItem } from '@/test-helpers/api-responses/copyright'
import { makeBusyUsStaffCase } from '@/test-helpers/api-responses/copyright-staff-case'
import { CopyrightStaffCase } from './copyright-staff-case'
import type { SubmitReview } from './copyright-staff-review-buttons'

vi.mock(import('@/lib/api/client/copyright-notices'), async importOriginal => ({
  ...(await importOriginal()),
  reviewCopyrightRestriction: vi
    .fn<typeof reviewCopyrightRestriction>()
    .mockResolvedValue(undefined),
}))
vi.mock(import('@/lib/api/client/copyright-guest'), async importOriginal => ({
  ...(await importOriginal()),
  listCopyrightGuestCapabilities: vi.fn<typeof listCopyrightGuestCapabilities>().mockResolvedValue({
    copyright_guest_capabilities: [],
    page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
  }),
}))

const submit: SubmitReview = action => {
  void action()
}

const busyCase = makeBusyUsStaffCase()
const notice = makeCopyrightStaffQueueItem({
  targets: busyCase.targets,
  restrictions: busyCase.restrictions.toReversed().map(restriction => ({
    ...restriction,
    status: 'pending_review',
  })),
})

describe('CopyrightStaffCase restriction decisions', () => {
  it.each([
    ['Confirm restriction', 'confirm'],
    ['Reverse restriction', 'reverse'],
  ] as const)('records the assessment decision when staff selects %s', async (label, decision) => {
    await act(async () => {
      render(
        <CopyrightStaffCase
          notice={notice}
          pending={false}
          rationale='Reviewed evidence.'
          submit={submit}
          submitRecovery={submit}
        />,
      )
    })

    const sections = screen.getAllByRole('region', { name: /^Restriction review for/ })
    expect(sections).toHaveLength(2)
    for (const [index, restriction] of notice.restrictions.entries()) {
      const target = notice.targets.find(item => item.id === restriction.target_id)!
      const section = sections[index]!
      expect(within(section).getByRole('link', { name: target.hosted_use_url })).toHaveAttribute(
        'href',
        target.hosted_use_url,
      )
      vi.mocked(reviewCopyrightRestriction).mockClear()
      await act(async () => {
        fireEvent.click(within(section).getByRole('button', { name: label }))
      })
      expect(reviewCopyrightRestriction).toHaveBeenCalledExactlyOnceWith(
        notice.id,
        restriction.id,
        decision,
        'Reviewed evidence.',
      )
    }
  })

  it.each(['pending_review', 'confirmed'] as const)(
    'keeps a %s filing restriction visible without assessment restriction decisions',
    async status => {
      const filingNotice = makeCopyrightStaffQueueItem({
        targets: busyCase.targets,
        restrictions: [
          {
            ...busyCase.restrictions[1]!,
            status: 'pending_review',
            copyright_notice_submission_id: null,
          },
          {
            ...busyCase.restrictions[0]!,
            status,
            copyright_notice_submission_id: busyCase.legal_holds[0]!.submission_id,
          },
        ],
        legal_holds: busyCase.legal_holds,
      })
      await act(async () => {
        render(
          <CopyrightStaffCase
            notice={filingNotice}
            pending={false}
            rationale='Reviewed evidence.'
            submit={submit}
            submitRecovery={submit}
          />,
        )
      })
      const filingSection = screen.getByRole('region', {
        name: `Restriction review for ${busyCase.targets[0]!.hosted_use_url}`,
      })
      const assessmentSection = screen.getByRole('region', {
        name: `Restriction review for ${busyCase.targets[1]!.hosted_use_url}`,
      })
      expect(
        within(filingSection).getByRole('link', { name: busyCase.targets[0]!.hosted_use_url }),
      ).toBeInTheDocument()
      expect(within(filingSection).getByText(/Material withheld for a court/)).toBeInTheDocument()
      expect(
        within(filingSection).queryByRole('button', { name: 'Confirm restriction' }),
      ).not.toBeInTheDocument()
      expect(
        within(filingSection).queryByRole('button', { name: 'Reverse restriction' }),
      ).not.toBeInTheDocument()
      expect(
        within(assessmentSection).getByRole('button', { name: 'Confirm restriction' }),
      ).toBeInTheDocument()
      expect(
        within(assessmentSection).getByRole('button', { name: 'Reverse restriction' }),
      ).toBeInTheDocument()
      expect(within(assessmentSection).queryByText(/Material withheld for a court/)).toBeNull()
      expect(
        screen.getByRole('heading', { name: 'Court or Copyright Claims Board filing' }),
      ).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Record assessment' })).toBeInTheDocument()
    },
  )

  it('describes an unavailable target without displaying its identifier', async () => {
    const restriction = { ...notice.restrictions[0]!, target_id: 'missing-target' }
    await act(async () => {
      render(
        <CopyrightStaffCase
          notice={{ ...notice, restrictions: [restriction] }}
          pending={false}
          rationale='Reviewed evidence.'
          submit={submit}
          submitRecovery={submit}
        />,
      )
    })
    const section = screen.getByRole('region', {
      name: 'Restriction review for unavailable hosted material',
    })
    expect(within(section).getByText('Hosted material reference unavailable.')).toBeInTheDocument()
    expect(within(section).queryByRole('link')).not.toBeInTheDocument()
    expect(section).not.toHaveTextContent('missing-target')
  })

  it('breaks long hosted-use URLs in restriction review links and wraps guest access text', async () => {
    await act(async () => {
      render(
        <CopyrightStaffCase
          notice={notice}
          pending={false}
          rationale='Reviewed evidence.'
          submit={submit}
          submitRecovery={submit}
        />,
      )
    })
    const targetUrl = notice.targets[0]!.hosted_use_url
    const section = screen.getByRole('region', { name: `Restriction review for ${targetUrl}` })
    expect(within(section).getByRole('link', { name: targetUrl })).toHaveClass('break-all')
    expect(screen.getByRole('link', { name: 'guest filing page' }).parentElement).toHaveClass(
      '[overflow-wrap:anywhere]',
    )
  })
})
