import '@/test-helpers/components/path-breadcrumbs.mock-support'
import { defaultTranslator } from '@/test-helpers/i18n/default-translator'
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { makeCopyrightEuParticipantNotice } from '@/test-helpers/api-responses/copyright-eu'
import { CopyrightEuNoticeDetail } from './copyright-eu-notice-detail'

describe('CopyrightEuNoticeDetail', () => {
  it('renders a no-action case and its stored statement with EU redress', () => {
    render(
      <CopyrightEuNoticeDetail
        t={defaultTranslator}
        uiLocale='en-US'
        notice={makeCopyrightEuParticipantNotice()}
      />,
    )
    expect(screen.getByText('No action was taken.')).toBeInTheDocument()
    expect(screen.getByText(/Automated means: none/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Complain about this decision' })).toHaveAttribute(
      'href',
      '/copyright/notices/019f0000-0000-7000-8000-000000000001/complaint',
    )
    expect(screen.queryByRole('link', { name: 'Appeal' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Counter-notice' })).not.toBeInTheDocument()
  })
  it('shows a reopened notice without another complaint link', () => {
    render(
      <CopyrightEuNoticeDetail
        t={defaultTranslator}
        uiLocale='en-US'
        notice={makeCopyrightEuParticipantNotice({
          reopenedAt: '2026-10-04T12:00:00Z',
          canSubmit: false,
        })}
      />,
    )
    expect(
      screen.getByText('Your complaint was upheld. Staff are deciding this notice again.'),
    ).toBeInTheDocument()
    expect(
      screen.queryByRole('link', { name: 'Complain about this decision' }),
    ).not.toBeInTheDocument()
  })
  it('shows the pre-decision state and no complaint cutoff for a never-informed viewer', () => {
    render(
      <CopyrightEuNoticeDetail
        t={defaultTranslator}
        uiLocale='en-US'
        notice={makeCopyrightEuParticipantNotice({
          outcome: null,
          decided_at: null,
          canSubmit: false,
          windowEndsAt: null,
        })}
      />,
    )
    expect(screen.getByText('A moderator is reviewing this notice.')).toBeInTheDocument()
    expect(screen.queryByText(/Complaint period ends/)).not.toBeInTheDocument()
    expect(
      screen.queryByRole('link', { name: 'Complain about this decision' }),
    ).not.toBeInTheDocument()
  })

  it('leaves the claimant out of the heading while the notice has none', () => {
    render(
      <CopyrightEuNoticeDetail
        t={defaultTranslator}
        uiLocale='en-US'
        notice={{
          ...makeCopyrightEuParticipantNotice(),
          claimant: null,
          received_at: '2026-10-01T12:00:00Z',
        }}
      />,
    )
    expect(screen.getByText('EU DSA · 2026-10-01')).toBeInTheDocument()
    expect(screen.queryByText(/Claimant unavailable/)).not.toBeInTheDocument()
  })

  it('shows the hosted use link and full complaint decision rationale', () => {
    const hostedUseUrl = 'https://voucha.ai/discussion/019f0000-0000-7000-8000-000000000001'
    const rationale =
      'See https://voucha.ai/copyright/notices/019f0000-0000-7000-8000-000000000001/counter-notice.'
    const notice = makeCopyrightEuParticipantNotice({
      eu: {
        complaint: {
          can_submit: false,
          window_ends_at: null,
          request: null,
          decision: {
            staff_disposition: 'maintain',
            rationale,
            decided_at: '2026-10-03T12:00:00Z',
          },
        },
      },
    })
    render(
      <CopyrightEuNoticeDetail
        t={defaultTranslator}
        uiLocale='en-US'
        notice={{
          ...notice,
          targets: [
            {
              id: 'target-eu-1',
              surface: 'post-image',
              hosted_use_url: hostedUseUrl,
              restriction_status: 'active',
            },
          ],
        }}
      />,
    )

    expect(screen.getByRole('link', { name: hostedUseUrl })).toHaveAttribute('href', hostedUseUrl)
    expect(screen.getByText('Status: Active')).toBeVisible()
    expect(screen.getByText(rationale)).toBeVisible()
  })
})
