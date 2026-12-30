import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { makeCopyrightStaffQueueItem } from '@/test-helpers/api-responses/copyright'
import { CopyrightStaffStaydownMatches } from './copyright-staff-staydown-matches'

const LONG_HOSTED_URL = 'https://voucha.ai/discussion/019f0000-0000-7000-8000-000000000001'

describe('CopyrightStaffStaydownMatches', () => {
  it('shows the original hosted use and offers review', () => {
    const notice = makeCopyrightStaffQueueItem({
      targets: [
        {
          id: 'target-1',
          placement_key: 'image-placement:1',
          placement_revision: 1,
          image_id: 'image-1',
          surface: 'post-image',
          provenance: null,
          hosted_use_url: LONG_HOSTED_URL,
        },
      ],
      staydown_matches: [
        {
          id: 'match-1',
          image_id: 'upload-1',
          registered_image_id: 'registered-1',
          target_id: 'target-1',
          uploaded_by_id: 'user-1',
          uploaded_by_username: 'poster',
          uploaded_by_is_deleted: false,
          image_placement: null,
          match_kind: 'exact',
          hamming_distance: 0,
          matched_at: '2026-01-02T00:00:00.000Z',
        },
      ],
    })

    render(
      <CopyrightStaffStaydownMatches
        notice={notice}
        pending={false}
        submitRecovery={vi.fn<() => void>()}
      />,
    )

    expect(screen.getByRole('button', { name: 'Mark reviewed' })).toBeVisible()
    expect(
      screen.getByRole('link', { name: `Original hosted use: ${LONG_HOSTED_URL}` }),
    ).toBeVisible()
    expect(screen.getByText(/Uploaded by/)).toBeVisible()
    expect(screen.getByText(/Found/)).toBeVisible()
    expect(screen.getByRole('link', { name: '@poster' })).toBeVisible()
  })

  it('renders Unnamed user for an unnamed active uploader', () => {
    const notice = makeCopyrightStaffQueueItem({
      staydown_matches: [
        {
          id: 'match-1',
          image_id: 'upload-1',
          registered_image_id: 'registered-1',
          target_id: 'target-1',
          uploaded_by_id: 'user-1',
          uploaded_by_username: null,
          uploaded_by_is_deleted: false,
          image_placement: null,
          match_kind: 'exact',
          hamming_distance: 0,
          matched_at: '2026-01-02T00:00:00.000Z',
        },
      ],
    })

    render(
      <CopyrightStaffStaydownMatches
        notice={notice}
        pending={false}
        submitRecovery={vi.fn<() => void>()}
      />,
    )

    expect(screen.getByText(/Unnamed user/)).toBeVisible()
    expect(screen.queryByText(/Deleted user/)).not.toBeInTheDocument()
  })

  it('renders Deleted user for a soft-deleted uploader', () => {
    const notice = makeCopyrightStaffQueueItem({
      staydown_matches: [
        {
          id: 'match-1',
          image_id: 'upload-1',
          registered_image_id: 'registered-1',
          target_id: 'target-1',
          uploaded_by_id: 'user-1',
          uploaded_by_username: null,
          uploaded_by_is_deleted: true,
          image_placement: null,
          match_kind: 'exact',
          hamming_distance: 0,
          matched_at: '2026-01-02T00:00:00.000Z',
        },
      ],
    })

    render(
      <CopyrightStaffStaydownMatches
        notice={notice}
        pending={false}
        submitRecovery={vi.fn<() => void>()}
      />,
    )

    expect(screen.getByText(/Uploaded by Deleted user\./)).toBeVisible()
    expect(screen.getByText(/Found/)).toBeVisible()
    expect(screen.queryByText(/Unnamed user/)).not.toBeInTheDocument()
  })
})
