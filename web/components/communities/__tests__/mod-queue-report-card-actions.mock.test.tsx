import { act, fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { navMockModule } from '@/test-helpers/next-navigation-mock'
import { ModQueueReportCardActions } from '../mod-queue-report-card-actions'
import { useModQueueReportActions } from '../use-mod-queue-report-actions'

const openModmailThreadForReport = vi.hoisted(() => vi.fn<VitestLooseMock>())

vi.mock(
  import('next/navigation'),
  () => navMockModule as unknown as typeof import('next/navigation'),
)
vi.mock(import('@/lib/api/client/modmail'), () => ({ openModmailThreadForReport }))

vi.mock(import('@/lib/feature-flags/use-feature-flags'), () => ({
  useFeatureFlags: () => ({ moderationQueueClaims: false }),
}))

vi.mock(import('@/components/communities/mod-queue-warn-button'), () => ({
  ModQueueWarnButton: () => <div />,
}))

const actions = {
  claims: new Map(),
  discussions: new Map(),
  escalations: new Map(),
  modmails: new Map(),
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

function TwoReports() {
  const reportActions = useModQueueReportActions({ communitySlug: 'community' })
  return ['first', 'second'].map(id => (
    <section
      key={id}
      aria-label={id}
    >
      <ModQueueReportCardActions
        bulkDisabled={false}
        communitySlug='community'
        currentUserId='staff'
        isStaff
        loading={null}
        onResolve={vi.fn<VitestLooseMock>()}
        report={{ id, entity_type: 'user' } as never}
        reportActions={reportActions}
      />
    </section>
  ))
}

describe('overlapping modmail requests', () => {
  it('keeps each button disabled until its own request finishes', async () => {
    const first = Promise.withResolvers<unknown>()
    const second = Promise.withResolvers<unknown>()
    openModmailThreadForReport
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise)
    const { container } = render(<TwoReports />)
    const [firstButton, secondButton] = container.querySelectorAll(
      '[data-pw="send-modmail-button"]',
    )

    fireEvent.click(firstButton!)
    fireEvent.click(secondButton!)
    expect(firstButton).toBeDisabled()
    expect(secondButton).toBeDisabled()

    await act(async () => second.resolve({ conversation: { id: 'thread-2' } }))
    expect(firstButton).toBeDisabled()
    expect(secondButton).toBeEnabled()

    await act(async () => first.resolve({ conversation: { id: 'thread-1' } }))
    expect(firstButton).toBeEnabled()
    expect(openModmailThreadForReport).toHaveBeenCalledTimes(2)
  })
})
