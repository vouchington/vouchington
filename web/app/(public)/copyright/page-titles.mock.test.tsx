import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock(import('@/lib/auth/require-current-user'), () => ({
  requireCurrentUser: vi.fn<VitestLooseMock>(),
}))
vi.mock(import('@/lib/api/server/copyright-notices'), () => ({
  getCopyrightNotices: vi.fn<VitestLooseMock>(),
  getCopyrightNoticeServer: vi.fn<VitestLooseMock>(),
  getCopyrightParticipantNoticeServer: vi.fn<VitestLooseMock>(),
}))

import { requireCurrentUser } from '@/lib/auth/require-current-user'
import {
  getCopyrightNotices,
  getCopyrightParticipantNoticeServer,
} from '@/lib/api/server/copyright-notices'
import { metadata as counterNoticeMetadata } from './counter-notice/page'
import { metadata as designatedAgentMetadata } from './designated-agent/page'
import { metadata as repeatInfringerMetadata } from './repeat-infringer-policy/page'
import CopyrightNoticesPage, { metadata as noticesListMetadata } from './notices/page'
import { metadata as noticeDetailMetadata } from './notices/[id]/page'
import { generateMetadata as generateAppealMetadata } from './notices/[id]/appeal/page'
import { generateMetadata as generateComplaintMetadata } from './notices/[id]/complaint/page'
import { metadata as guestMetadata } from './notices/[id]/guest/page'
import { generateMetadata as generateResponseCounterNoticeMetadata } from './notices/[id]/counter-notice/page'

const mockParticipant = vi.mocked(getCopyrightParticipantNoticeServer)

describe('copyright page titles and empty state', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(requireCurrentUser).mockResolvedValue({} as never)
  })

  it('gives every other copyright page its own title', () => {
    expect(counterNoticeMetadata).toMatchObject({ title: 'Counter-notice and restoration' })
    expect(designatedAgentMetadata).toMatchObject({ title: 'Designated agent status' })
    expect(repeatInfringerMetadata).toMatchObject({ title: 'Repeat-infringer policy' })
    expect(noticesListMetadata).toMatchObject({ title: 'Accepted copyright notices' })
    expect(noticeDetailMetadata).toMatchObject({ title: 'Copyright case' })
    expect(guestMetadata).toMatchObject({ title: 'Copyright case filing' })
    for (const metadata of [noticeDetailMetadata, noticesListMetadata])
      expect(metadata.robots).toMatchObject({ index: false })
  })

  it('titles the poster and complainant pages only for viewers who can use them', async () => {
    const params = { params: Promise.resolve({ id: 'notice-1' }) }
    mockParticipant.mockResolvedValue({
      viewer_role: 'poster',
      jurisdiction: 'us_dmca',
      respondable_target_ids: ['target-1'],
    } as never)
    expect(await generateAppealMetadata(params)).toMatchObject({ title: 'Appeal copyright action' })
    expect(await generateResponseCounterNoticeMetadata(params)).toMatchObject({
      title: 'Counter-notice',
    })
    mockParticipant.mockResolvedValue({
      jurisdiction: 'eu_dsa',
      eu: { complaint: { can_submit: true } },
    } as never)
    expect(await generateComplaintMetadata(params)).toMatchObject({
      title: 'Copyright decision complaint',
    })

    mockParticipant.mockResolvedValue(null)
    expect(await generateAppealMetadata(params)).toEqual({})
    expect(await generateResponseCounterNoticeMetadata(params)).toEqual({})
    expect(await generateComplaintMetadata(params)).toEqual({})
  })

  it('shows an empty state when there are no accepted notices', async () => {
    vi.mocked(getCopyrightNotices).mockResolvedValue({
      copyright_notices: [],
      page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
    })
    render(await CopyrightNoticesPage({ searchParams: Promise.resolve({}) }))
    expect(screen.getByText('No accepted copyright notices')).toBeInTheDocument()
  })

  it('keeps load more instead of the empty state when an empty page has a next page', async () => {
    vi.mocked(getCopyrightNotices).mockResolvedValue({
      copyright_notices: [],
      page_info: { has_next_page: true, start_cursor: null, end_cursor: 'cursor-1' },
    })
    render(await CopyrightNoticesPage({ searchParams: Promise.resolve({}) }))
    expect(screen.queryByText('No accepted copyright notices')).not.toBeInTheDocument()
    expect(screen.getByText('Load more accepted copyright notices')).toBeInTheDocument()
  })

  it('redirects a signed-out viewer before fetching the notice for a title', async () => {
    const params = { params: Promise.resolve({ id: 'notice-1' }) }
    vi.mocked(requireCurrentUser).mockRejectedValue(new Error('NEXT_REDIRECT'))
    await expect(generateAppealMetadata(params)).rejects.toThrow('NEXT_REDIRECT')
    await expect(generateResponseCounterNoticeMetadata(params)).rejects.toThrow('NEXT_REDIRECT')
    await expect(generateComplaintMetadata(params)).rejects.toThrow('NEXT_REDIRECT')
    expect(mockParticipant).not.toHaveBeenCalled()
  })
})
