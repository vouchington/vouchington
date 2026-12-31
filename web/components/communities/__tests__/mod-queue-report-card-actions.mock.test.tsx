import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ModQueueReportCardActions } from '../mod-queue-report-card-actions'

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
})

describe('reported comment removal gating', () => {
  it('hides Remove for reported comments when canRemoveReportedComments is false, keeping it for posts', () => {
    const { rerender } = render(
      <ModQueueReportCardActions
        bulkDisabled={false}
        canRemoveReportedComments={false}
        communitySlug='community'
        currentUserId='site-mod'
        isStaff
        loading={null}
        onRemove={vi.fn<VitestLooseMock>()}
        onResolve={vi.fn<VitestLooseMock>()}
        report={{ id: 'report-comment', entity_type: 'comment' } as never}
        reportActions={actions as never}
      />,
    )
    expect(screen.queryByRole('button', { name: 'Remove' })).not.toBeInTheDocument()

    rerender(
      <ModQueueReportCardActions
        bulkDisabled={false}
        canRemoveReportedComments={false}
        communitySlug='community'
        currentUserId='site-mod'
        isStaff
        loading={null}
        onRemove={vi.fn<VitestLooseMock>()}
        onResolve={vi.fn<VitestLooseMock>()}
        report={{ id: 'report-post', entity_type: 'post' } as never}
        reportActions={actions as never}
      />,
    )
    expect(screen.getByRole('button', { name: 'Remove' })).toBeInTheDocument()
  })
})
