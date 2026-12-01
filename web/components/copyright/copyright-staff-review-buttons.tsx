import { Button } from '@/components/ui/button'

export type SubmitReview = (action: () => Promise<unknown>, success: string) => void

/** Deliberately separate from review decisions, which require a staff rationale. */
export type SubmitRecovery = (action: () => Promise<unknown>, success: string) => void

export function ReviewButtons({
  pending,
  canSubmit,
  submit,
  approve,
  reject,
  heading,
  description,
  approveLabel,
  rejectLabel,
}: {
  pending: boolean
  canSubmit: boolean
  submit: SubmitReview
  approve: () => Promise<unknown>
  reject: () => Promise<unknown>
  heading: string
  description: string
  approveLabel: string
  rejectLabel: string
}) {
  return (
    <section className='space-y-2'>
      <h3 className='font-medium'>{heading}</h3>
      <p className='text-sm [overflow-wrap:anywhere]'>{description}</p>
      <div className='flex flex-wrap gap-2'>
        <Button
          data-pw='copyright-staff-review-buttons-approve'
          disabled={pending || !canSubmit}
          onClick={() => submit(approve, `${approveLabel} recorded.`)}
        >
          {approveLabel}
        </Button>
        <Button
          data-pw='copyright-staff-review-buttons-reject'
          variant='destructive'
          disabled={pending || !canSubmit}
          onClick={() => submit(reject, `${rejectLabel} recorded.`)}
        >
          {rejectLabel}
        </Button>
      </div>
    </section>
  )
}
