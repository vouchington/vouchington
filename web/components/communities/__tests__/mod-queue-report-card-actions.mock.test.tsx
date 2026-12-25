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
