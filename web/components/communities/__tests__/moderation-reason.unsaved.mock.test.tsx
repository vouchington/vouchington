import { fireEvent, screen } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { navMockModule } from '@/test-helpers/next-navigation-mock'
import { asksThenStays, renderWithSiteLink, typeInto } from '@/test-helpers/unsaved-changes'
import { BulkRemovalReason } from '@/components/moderation/bulk-removal-reason'
import { ApplicationReviewCard } from '../application-review-card'
import { CustomEvalSuite } from '../custom-eval-suite'
import { ModQueueRejectForm } from '../mod-queue-reject-form'
import type { CommunityApplicationSummary } from '@/types/api-responses'

vi.mock(import('next/navigation'), () => navMockModule)

function Stateful({
  render,
}: {
  render: (v: string, set: (v: string) => void) => React.ReactNode
}) {
  const [value, setValue] = useState('')
  return render(value, setValue)
}

const noop = () => undefined
const application = {
  id: 'application-1',
  status: 'pending',
  created_at: '2026-01-01T00:00:00Z',
  answer_count: 0,
  message_preview: null,
} as unknown as CommunityApplicationSummary

describe('rejection and removal reasons', () => {
  it.each([
    {
      name: 'mod queue rejection',
      label: 'Rejection reason',
      render: (value: string, set: (v: string) => void) => (
        <ModQueueRejectForm
          bulkDisabled={false}
          isStaff={false}
          loading={false}
          onCancel={noop}
          onReasonChange={set}
          onSubmit={() => set('')}
          postId='post-1'
          reason={value}
        />
      ),
      save: /confirm/i,
    },
    {
      name: 'application rejection',
      label: 'Rejection reason',
      render: (value: string, set: (v: string) => void) => (
        <ApplicationReviewCard
          application={application}
          isLoading={false}
          isRejecting
          onApprove={noop}
          onCancelReject={noop}
          onConfirmReject={() => set('')}
          onRejectionReasonChange={set}
          onShowDetails={noop}
          onStartReject={noop}
          rejectionReason={value}
          user={undefined}
        />
      ),
      save: /confirm/i,
    },
  ])('asks about a typed $name reason', ({ label, render, save }) => {
    renderWithSiteLink(<Stateful render={render} />)
    typeInto(label, 'Off topic')
    expect(asksThenStays()).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: save }))
    expect(asksThenStays()).toBe(false)
  })

  it('asks about a bulk removal reason while it is typed', () => {
    renderWithSiteLink(
      <Stateful
        render={(value, set) => (
          <BulkRemovalReason
            commentsDropPrivateNote={false}
            publishedContentDropsReason={false}
            value={value}
            onChange={set}
          />
        )}
      />,
    )
    typeInto('Bulk removal reason', 'Spam')
    expect(asksThenStays()).toBe(true)
    typeInto('Bulk removal reason', '')
    expect(asksThenStays()).toBe(false)
  })

  it('asks about a custom case until it is cleared or saved', () => {
    renderWithSiteLink(
      <CustomEvalSuite
        busy={false}
        create={(_rule, _text, _matches, _action, form) => form.reset()}
      />,
    )
    const rule = screen.getAllByRole('textbox')[0]!
    fireEvent.change(rule, { target: { value: 'No spam' } })
    expect(asksThenStays()).toBe(true)
    fireEvent.change(rule, { target: { value: '' } })
    expect(asksThenStays()).toBe(false)
    fireEvent.change(rule, { target: { value: 'No spam' } })
    fireEvent.submit(rule.closest('form')!)
    expect(asksThenStays()).toBe(false)
  })

  it('closes the application rejection from its own Cancel without asking', () => {
    function Card() {
      const [isRejecting, setIsRejecting] = useState(true)
      const [reason, setReason] = useState('')
      return (
        <ApplicationReviewCard
          application={application}
          isLoading={false}
          isRejecting={isRejecting}
          onApprove={noop}
          onCancelReject={() => setIsRejecting(false)}
          onConfirmReject={noop}
          onRejectionReasonChange={setReason}
          onShowDetails={noop}
          onStartReject={noop}
          rejectionReason={reason}
          user={undefined}
        />
      )
    }
    renderWithSiteLink(<Card />)
    typeInto('Rejection reason', 'Needs a fuller answer')

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))

    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(asksThenStays()).toBe(false)
  })
})
