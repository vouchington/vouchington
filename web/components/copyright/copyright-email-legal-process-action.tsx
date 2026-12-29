import { UnsavedChangesGuard } from '@/components/shared/unsaved-changes-guard'
import { useTranslations } from '@/lib/i18n/use-translations'
import { useId, useState } from 'react'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { useRowFocus } from '@vouchington/react-focus'
import {
  listCopyrightEmailIntakes,
  recordCopyrightEmailIntakeLegalProcess,
  type CopyrightEmailIntake,
} from '@/lib/api/client/copyright-email-intakes'
import type { CopyrightEmailIntakeQueuePage } from '@/types/copyright-notices'
import {
  COPYRIGHT_EMAIL_LEGAL_PROCESS_REASON_MAX_LENGTH as maxLength,
  copyrightEmailLegalProcessReasonLength,
  isValidCopyrightEmailLegalProcessReason,
} from './copyright-email-legal-process-model'
import { copyrightEmailActionError } from './copyright-email-review-decision'
import { isSeparateCopyrightEmailCase } from './copyright-email-review-path'

// Records a separate-case email intake as legal process (for example a subpoena) so it stops
// waiting for review without a reply or a case. Duplicate Message-IDs and conflicting ancestor
// cases use this path too. The reason is never echoed back: it is typed here, sent once, and kept
// encrypted on the server. `onRecorded` receives the refreshed queue, or null when the decision
// was recorded but the queue could not be reloaded.
export function CopyrightEmailLegalProcessAction({
  detail,
  disabled,
  onRecorded,
}: {
  detail: Pick<CopyrightEmailIntake, 'id' | 'review_path'>
  disabled: boolean
  onRecorded: (queue: CopyrightEmailIntakeQueuePage | null) => void
}) {
  const t = useTranslations()
  const countId = useId()
  const [confirming, setConfirming] = useState(false)
  const [reason, setReason] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const formFocus = useRowFocus<HTMLElement>({
    editingId: confirming ? detail.id : null,
    confirmingId: null,
  })
  if (!isSeparateCopyrightEmailCase(detail.review_path)) return null
  const length = copyrightEmailLegalProcessReasonLength(reason)
  const tooLong = length > maxLength

  async function confirm() {
    setPending(true)
    setError(null)
    try {
      await recordCopyrightEmailIntakeLegalProcess(detail.id, reason.trim())
    } catch (err) {
      setError(copyrightEmailActionError(err, t('shared.requestError.legal')))
      setPending(false)
      return
    }
    const queue = await listCopyrightEmailIntakes().catch(() => null)
    setPending(false)
    onRecorded(queue)
  }
  function cancel() {
    setConfirming(false)
    setReason('')
    setError(null)
  }

  return (
    <section
      ref={formFocus}
      className='space-y-3 rounded border p-3'
    >
      <h3 className='font-medium'>Legal process</h3>
      <p className='text-sm text-muted-foreground'>
        For a subpoena or other legal process sent to this address. It records who decided and why,
        removes the email from this queue, and sends no reply. It does not approve or reject the
        email as a copyright notice, so no case is opened. It cannot be undone.
      </p>
      {error && (
        <Alert variant='destructive'>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      {confirming ? (
        <div
          className='space-y-2'
          data-focus-row={detail.id}
        >
          <fieldset
            className='min-w-0 space-y-2'
            disabled={disabled || pending}
          >
            <Textarea
              aria-describedby={countId}
              aria-invalid={tooLong}
              aria-label='Legal process reason'
              onChange={event => setReason(event.target.value)}
              placeholder='Short reason, for example the kind of legal process and who handles it'
              value={reason}
            />
            <p
              className={tooLong ? 'text-xs text-destructive' : 'text-xs text-muted-foreground'}
              id={countId}
            >
              {`${length.toLocaleString('en-US')} / ${maxLength.toLocaleString('en-US')}`}
            </p>
          </fieldset>
          <UnsavedChangesGuard dirty={reason !== ''} />
          <div className='flex flex-wrap gap-2'>
            <Button
              data-pw='copyright-email-legal-process-action-confirm'
              disabled={disabled || pending || !isValidCopyrightEmailLegalProcessReason(reason)}
              onClick={confirm}
              variant='destructive'
            >
              Confirm legal process
            </Button>
            <Button
              data-pw='copyright-email-legal-process-action-cancel'
              disabled={pending}
              onClick={cancel}
              variant='outline'
            >
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <div data-focus-row={detail.id}>
          <Button
            data-pw='copyright-email-legal-process-action-open-confirm'
            disabled={disabled}
            onClick={() => setConfirming(true)}
            variant='outline'
          >
            Record as legal process
          </Button>
        </div>
      )}
    </section>
  )
}
