import { render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ModQueuePostCardActions } from '../mod-queue-post-card-actions'

vi.mock(import('@/lib/feature-flags/use-feature-flags'), () => ({
  useFeatureFlags: () => ({ moderationQueueClaims: false }),
}))

vi.mock(import('@/components/communities/mod-queue-warn-button'), () => ({
  ModQueueWarnButton: () => <div />,
}))

const actions = {
  pendingClaims: new Map(),
  discussingId: null,
  pendingEscalations: new Map(),
  sendingModmail: null,
  handleClaim: vi.fn<VitestLooseMock>(),
  handleRelease: vi.fn<VitestLooseMock>(),
  handleDeEscalate: vi.fn<VitestLooseMock>(),
  handleDiscuss: vi.fn<VitestLooseMock>(),
  handleEscalate: vi.fn<VitestLooseMock>(),
  handleSendModmail: vi.fn<VitestLooseMock>(),
}

describe('moderation queue claims switched off', () => {
  it('offers no claim or release control on a queued post', () => {
    const { container } = render(
      <ModQueuePostCardActions
        activeAction={null}
        bulkDisabled={false}
        currentUserId='moderator'
        isStaff={false}
        loading={null}
        onApprove={vi.fn<VitestLooseMock>()}
        onCancelReject={vi.fn<VitestLooseMock>()}
        onRejectStart={vi.fn<VitestLooseMock>()}
        onRejectSubmit={vi.fn<VitestLooseMock>()}
        onRejectionReasonChange={vi.fn<VitestLooseMock>()}
        post={{ id: 'post' } as never}
        postActions={actions as never}
        rejectionReason=''
      />,
    )

    expect(container.querySelector('[data-pw="mod-queue-reject"]')).toBeInTheDocument()
    expect(container.querySelector('[data-pw="claim-post-button"]')).not.toBeInTheDocument()
    expect(container.querySelector('[data-pw="release-post-button"]')).not.toBeInTheDocument()
  })
})
