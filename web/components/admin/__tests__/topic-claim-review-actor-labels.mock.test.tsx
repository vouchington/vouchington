import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

vi.mock(
  import('next/navigation'),
  () =>
    ({
      useRouter: () => ({ refresh: vi.fn<() => void>() }),
    }) as unknown as typeof import('next/navigation'),
)

import { TopicClaimReview } from '../topic-claim-review'
import type { TopicClaim } from '@/types/topic-claims'

function makeClaim(overrides: Partial<TopicClaim> = {}): TopicClaim {
  return {
    id: 'claim-1234',
    topic_id: 'topic-abcd',
    topic_name: 'Example topic',
    claimant_user_id: 'user-1',
    claimant_username: 'claimant',
    claimant_display_name: null,
    claimant_is_deleted: false,
    verification_method: null,
    claimed_role: 'Card issuer',
    evidence: 'See official website.',
    submitted_at: null,
    verified_at: null,
    verified_by_id: null,
    rejected_at: null,
    rejected_by_id: null,
    rejection_reason: null,
    revoked_at: null,
    revoked_by_id: null,
    revocation_reason: null,
    verification_hostname_id: null,
    verification_token_issued_at: null,
    domain_verified_at: null,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    ...overrides,
  }
}

describe('TopicClaimReview actor labels', () => {
  it('renders named claimant', () => {
    render(<TopicClaimReview claim={makeClaim()} />)
    expect(screen.getByText(/claimant/)).toBeInTheDocument()
  })

  it('renders Unnamed user for an unnamed active claimant', () => {
    render(
      <TopicClaimReview
        claim={makeClaim({
          claimant_username: null,
          claimant_display_name: null,
          claimant_is_deleted: false,
        })}
      />,
    )
    expect(screen.getByText(/Unnamed user/)).toBeInTheDocument()
    expect(screen.queryByText(/Deleted user/)).not.toBeInTheDocument()
  })

  it('renders Deleted user for a soft-deleted claimant', () => {
    render(
      <TopicClaimReview
        claim={makeClaim({
          claimant_username: null,
          claimant_display_name: null,
          claimant_is_deleted: true,
        })}
      />,
    )
    expect(screen.getByText(/Deleted user/)).toBeInTheDocument()
    expect(screen.queryByText(/Unnamed user/)).not.toBeInTheDocument()
  })
})
