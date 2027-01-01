import '@/test-helpers/components/path-breadcrumbs.mock-support'
import '@/test-helpers/i18n/mock-json-messages'
import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { notFound } from 'next/navigation'

vi.mock(import('next/navigation'), async importOriginal => {
  const actual = await importOriginal()
  return {
    ...actual,
    notFound: vi.fn<typeof notFound>(() => {
      throw new Error('NEXT_HTTP_ERROR_FALLBACK;404')
    }),
  }
})

vi.mock(import('@/lib/auth/require-current-user'), () => ({
  requireCurrentUser: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/auth/get-current-user'), () => ({
  getCurrentUser: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/api/server/copyright-notices'), () => ({
  getCopyrightNotices: vi.fn<VitestLooseMock>(),
  getCopyrightJurisdictionAvailabilityServer: vi.fn<VitestLooseMock>(),
  getCopyrightNoticeServer: vi.fn<VitestLooseMock>(),
  getCopyrightParticipantNoticeServer: vi.fn<VitestLooseMock>(),
  getCopyrightReviewQueue: vi.fn<VitestLooseMock>(),
  getCopyrightEmailIntakeReviewQueue: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/components/copyright/copyright-notice-form'), () => ({
  CopyrightNoticeForm: () => <div>notice form</div>,
}))
vi.mock(import('@/components/copyright/copyright-appeal-form'), () => ({
  CopyrightAppealForm: () => <div>appeal form</div>,
}))
vi.mock(import('@/components/copyright/copyright-response-forms'), () => ({
  CopyrightCounterNoticeForm: () => <div>counter-notice form</div>,
}))
vi.mock(import('@/components/copyright/copyright-notice-detail'), () => ({
  CopyrightNoticeDetailView: ({ notice }) => (
    <div>notice detail {notice.timeline.map(event => event.event_type).join(',')}</div>
  ),
}))
vi.mock(import('@/components/copyright/copyright-staff-queue'), () => ({
  CopyrightStaffQueue: () => <div>staff queue</div>,
}))
vi.mock(import('@/components/copyright/copyright-email-review'), () => ({
  CopyrightEmailReview: ({ data }) => (
    <div>email review {data.copyright_email_intakes.map(intake => intake.id).join(',')}</div>
  ),
}))

import { requireCurrentUser } from '@/lib/auth/require-current-user'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import {
  getCopyrightJurisdictionAvailabilityServer,
  getCopyrightEmailIntakeReviewQueue,
  getCopyrightNoticeServer,
  getCopyrightNotices,
  getCopyrightParticipantNoticeServer,
  getCopyrightReviewQueue,
} from '@/lib/api/server/copyright-notices'
import { makeCopyrightJurisdictionAvailability } from '@/test-helpers/api-responses/copyright'
import {
  copyrightEmailIntakeId,
  makeCopyrightEmailQueuePage,
} from '@/test-helpers/components/copyright/copyright-email-review'
import CopyrightPage from './page'
import CounterNoticePage from './counter-notice/page'
import DesignatedAgentPage from './designated-agent/page'
import RepeatInfringerPolicyPage from './repeat-infringer-policy/page'
import CopyrightNoticesLayout from './notices/layout'
import CopyrightNoticesPage from './notices/page'
import NewCopyrightNoticePage, {
  generateMetadata as generateNewNoticeMetadata,
} from './notices/new/page'
import { generateMetadata as generateNewEuNoticeMetadata } from './eu-notices/new/page'
import CopyrightNoticePage from './notices/[id]/page'
import CopyrightAppealPage from './notices/[id]/appeal/page'
import CopyrightCounterNoticePage from './notices/[id]/counter-notice/page'
import CopyrightReviewQueuePage, {
  generateMetadata as generateReviewQueueMetadata,
} from './review-queue/page'
import CopyrightEmailReviewPage, {
  generateMetadata as generateEmailReviewMetadata,
} from './email-review/page'

const mockUser = vi.mocked(requireCurrentUser)
const mockViewer = vi.mocked(getCurrentUser)
const mockList = vi.mocked(getCopyrightNotices)
const mockAvailability = vi.mocked(getCopyrightJurisdictionAvailabilityServer)
const mockNotice = vi.mocked(getCopyrightNoticeServer)
const mockParticipant = vi.mocked(getCopyrightParticipantNoticeServer)
const mockReviewQueue = vi.mocked(getCopyrightReviewQueue)
const mockEmailQueue = vi.mocked(getCopyrightEmailIntakeReviewQueue)

describe('copyright pages', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockUser.mockResolvedValue({ roles: ['moderator'] } as never)
    mockAvailability.mockResolvedValue(makeCopyrightJurisdictionAvailability())
  })

  it('renders the public policy pages', async () => {
    render(await CopyrightPage())
    expect(screen.queryByRole('link', { name: 'Copyright review queue' })).toBeNull()
    expect(screen.getByRole('heading', { name: 'Copyright policy' })).toBeInTheDocument()
    render(await CounterNoticePage())
    expect(
      screen.getByRole('heading', { name: 'Counter-notice and restoration' }),
    ).toBeInTheDocument()
    render(await DesignatedAgentPage())
    expect(screen.getByRole('heading', { name: 'Designated agent status' })).toBeInTheDocument()
    render(await RepeatInfringerPolicyPage())
    expect(screen.getByRole('heading', { name: 'Repeat-infringer policy' })).toBeInTheDocument()
    render(<CopyrightNoticesLayout>layout child</CopyrightNoticesLayout>)
    expect(screen.getByText('layout child')).toBeInTheDocument()
  })

  it('links the copyright articles from the policy and counter-notice pages', async () => {
    const { unmount } = render(await CopyrightPage())
    expect(
      screen.getByRole('link', { name: 'Copyright and the DMCA on Vouchington' }),
    ).toHaveAttribute('href', '/article/copyright-and-dmca')
    expect(screen.getByRole('link', { name: 'How copyright complaints work' })).toHaveAttribute(
      'href',
      '/article/copyright-complaints',
    )
    unmount()
    render(await CounterNoticePage())
    expect(screen.getByRole('link', { name: 'How copyright complaints work' })).toHaveAttribute(
      'href',
      '/article/copyright-complaints',
    )
  })

  it('shows the EU filing link only when availability is confirmed', async () => {
    render(await CopyrightPage())
    expect(screen.queryByRole('link', { name: 'Submit an EU copyright notice' })).toBeNull()
    mockAvailability.mockResolvedValue(makeCopyrightJurisdictionAvailability(true))
    render(await CopyrightPage())
    expect(screen.getByRole('link', { name: 'Submit an EU copyright notice' })).toHaveAttribute(
      'href',
      '/copyright/eu-notices/new',
    )
  })

  it('hides the EU filing link when the availability read fails', async () => {
    mockAvailability.mockRejectedValue(new Error('unavailable'))
    render(await CopyrightPage())
    expect(screen.queryByRole('link', { name: 'Submit an EU copyright notice' })).toBeNull()
  })

  it('loads signed-in notice list, create, and staff queues', async () => {
    mockList.mockResolvedValue({
      copyright_notices: [
        {
          id: 'notice-1',
          jurisdiction: 'us_dmca',
          received_at: '2026-07-01T00:00:00.000Z',
          accepted_at: '2026-07-01T00:00:00.000Z',
          provisional_withholding_at: null,
          target_count: 1,
          claimant: null,
        },
      ],
      page_info: { has_next_page: true, start_cursor: 'a', end_cursor: 'b' },
    })
    mockReviewQueue.mockResolvedValue({
      copyright_notices: [],
      page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
    })
    mockEmailQueue.mockResolvedValue(makeCopyrightEmailQueuePage())
    render(await CopyrightNoticesPage({ searchParams: Promise.resolve({ after: 'cursor' }) }))
    expect(
      screen.getByRole('link', { name: /US DMCA · .* · Claimant unavailable/ }),
    ).toBeInTheDocument()
    expect(screen.getByText('Load more accepted copyright notices')).toBeInTheDocument()
    render(await NewCopyrightNoticePage())
    expect(screen.getByText('notice form')).toBeInTheDocument()
    render(await CopyrightReviewQueuePage())
    expect(screen.getByText('staff queue')).toBeInTheDocument()
    render(await CopyrightEmailReviewPage())
    expect(screen.getByText(`email review ${copyrightEmailIntakeId}`)).toBeInTheDocument()
  })

  it('titles the staff pages for staff and keeps them out of search indexes', async () => {
    mockViewer.mockResolvedValue({ roles: ['moderator'] } as never)

    expect(await generateReviewQueueMetadata()).toMatchObject({
      title: 'Copyright Review Queue | Staff',
      robots: { index: false, follow: false },
    })
    expect(await generateEmailReviewMetadata()).toMatchObject({
      title: 'Copyright Email Review | Staff',
      robots: { index: false, follow: false },
    })
  })

  it('does not give the staff title to members who get a 404', async () => {
    for (const viewer of [{ roles: [] }, null]) {
      mockViewer.mockResolvedValue(viewer as never)

      expect(await generateReviewQueueMetadata()).toEqual({})
      expect(await generateEmailReviewMetadata()).toEqual({})
    }
  })

  it('titles the notice filing pages', async () => {
    expect(await generateNewNoticeMetadata()).toMatchObject({ title: 'Copyright notice' })
    const newEuNoticeMetadata = await generateNewEuNoticeMetadata()
    expect(newEuNoticeMetadata).toMatchObject({ title: 'EU copyright notice' })
    expect(newEuNoticeMetadata.robots).not.toMatchObject({ index: false })
  })

  it('renders staff pages with breadcrumbs and no nested main landmark', async () => {
    mockReviewQueue.mockResolvedValue({
      copyright_notices: [],
      page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
    })
    mockUser.mockResolvedValue({ roles: ['administrator'] } as never)
    mockAvailability.mockResolvedValue(makeCopyrightJurisdictionAvailability(true))
    render(await CopyrightReviewQueuePage())
    expect(
      screen.getByText('Copyright review queue', { selector: '[aria-current="page"]' }),
    ).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 1, name: 'Copyright review queue' })).toBeVisible()
    render(await NewCopyrightNoticePage())
    expect(screen.queryByRole('main')).toBeNull()
  })

  it('loads a public notice and poster response routes', async () => {
    mockNotice.mockResolvedValue({ id: 'notice-1', timeline: [] } as never)
    mockParticipant.mockResolvedValue({
      viewer_role: 'poster',
      jurisdiction: 'us_dmca',
      respondable_target_ids: ['target-1'],
      timeline: [{ id: 'event-1', event_type: 'notice_received', created_at: '2026-07-01' }],
    } as never)
    render(await CopyrightNoticePage({ params: Promise.resolve({ id: 'notice-1' }) }))
    expect(screen.getByText('notice detail notice_received')).toBeInTheDocument()
    render(await CopyrightAppealPage({ params: Promise.resolve({ id: 'notice-1' }) }))
    expect(screen.getByText('appeal form')).toBeInTheDocument()
    render(await CopyrightCounterNoticePage({ params: Promise.resolve({ id: 'notice-1' }) }))
    expect(screen.getByText('counter-notice form')).toBeInTheDocument()
  })

  it('shows the member timeline when the viewer has no participant read model', async () => {
    mockNotice.mockResolvedValue({
      id: 'notice-1',
      timeline: [{ id: 'event-1', event_type: 'placement_withheld', created_at: '2026-07-01' }],
    } as never)
    mockParticipant.mockResolvedValue(null)
    render(await CopyrightNoticePage({ params: Promise.resolve({ id: 'notice-1' }) }))
    expect(screen.getByText('notice detail placement_withheld')).toBeInTheDocument()
  })

  it('returns notFound when the viewer cannot use staff or poster routes', async () => {
    mockUser.mockResolvedValue({ roles: ['user'] } as never)
    mockNotice.mockResolvedValue(null)
    mockParticipant.mockResolvedValue(null)
    await expect(CopyrightReviewQueuePage()).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;404')
    await expect(CopyrightEmailReviewPage()).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;404')
    await expect(
      CopyrightNoticePage({ params: Promise.resolve({ id: 'missing' }) }),
    ).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;404')
    await expect(
      CopyrightAppealPage({ params: Promise.resolve({ id: 'missing' }) }),
    ).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;404')
  })
})
