import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { buildCommunityNavTabs } from './communities/community-nav-tabs'
import { ModQueuePostCardActions } from './communities/mod-queue-post-card-actions'
import { ModQueueReportCardActions } from './communities/mod-queue-report-card-actions'

vi.mock(import('@/lib/feature-flags/use-feature-flags'), () => ({
  useFeatureFlags: () => ({ moderationQueueClaims: false }),
}))

vi.mock(import('@/components/communities/mod-queue-warn-button'), () => ({
  ModQueueWarnButton: () => <div />,
}))

const actions = {
  claimingId: null,
  discussingId: null,
  escalatingId: null,
  sendingModmail: null,
  handleClaim: vi.fn<VitestLooseMock>(),
  handleRelease: vi.fn<VitestLooseMock>(),
  handleDeEscalate: vi.fn<VitestLooseMock>(),
  handleDiscuss: vi.fn<VitestLooseMock>(),
  handleEscalate: vi.fn<VitestLooseMock>(),
  handleSendModmail: vi.fn<VitestLooseMock>(),
}

describe('moderation launch switches at their default', () => {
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

  it('offers no claim or release control on a report', () => {
    const { container } = render(
      <ModQueueReportCardActions
        bulkDisabled={false}
        communitySlug='community'
        currentUserId='moderator'
        isStaff={false}
        loading={null}
        onResolve={vi.fn<VitestLooseMock>()}
        report={{ id: 'report', entity_type: 'user' } as never}
        reportActions={actions as never}
      />,
    )

    expect(container.querySelector('[data-pw="discuss-report-button"]')).toBeInTheDocument()
    expect(container.querySelector('[data-pw="claim-report-button"]')).not.toBeInTheDocument()
    expect(screen.queryByText('Release')).not.toBeInTheDocument()
  })

  it('links a regular member to no transparency tab', () => {
    const tabs = buildCommunityNavTabs({
      base: '/communities/community',
      visibility: 'public',
      newsEnabled: false,
      membership: { removed_at: null } as never,
      currentUserRole: 'member',
    })

    expect(tabs.map(tab => tab.name)).not.toContain('moderation-transparency')
  })
})
