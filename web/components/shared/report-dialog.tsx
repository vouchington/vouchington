'use client'

import { useGuardedDismissal } from '@vouchington/react-unsaved-changes'
import { useState } from 'react'
import { toast } from 'sonner'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  submitReport,
  type ReportableEntityType,
  type ReportReason,
} from '@/lib/api/client/reports'
import { ApiError } from '@vouchington/api-client'
import { ReportDialogForm } from './report-dialog-form'
import { useTurnstileToken } from '@/hooks/use-turnstile-token'
import { markReportSubmitted, useAvailableReportReasons } from './report-state'
import { signedOutMessageOr } from '@/lib/api/signed-out-error'
import { useTranslations } from '@/lib/i18n/use-translations'

interface Props {
  initialNote?: string
  entityType: ReportableEntityType
  entityId: string
  open: boolean
  onOpenChange: (v: boolean) => void
}

export function ReportDialog(props: Props) {
  const availability = useAvailableReportReasons(props.entityType, props.entityId)
  return (
    <ViewerReportDialog
      key={JSON.stringify([availability.viewerId, props.entityType, props.entityId])}
      {...props}
      {...availability}
    />
  )
}

// The editable report field accepts 1,000 UTF-16 units, even when the source
// note is longer. Leave the original displayed note intact.
function reportExcerpt(note: string) {
  if (note.length <= 1_000) return note
  const end = (note.codePointAt(998) ?? 0) > 0xffff ? 998 : 999
  return `${note.slice(0, end)}…`
}

function ViewerReportDialog({
  initialNote = '',
  viewerId,
  canFlagForProof,
  canReportOrdinary,
  entityType,
  entityId,
  open,
  onOpenChange,
}: Props & ReturnType<typeof useAvailableReportReasons>) {
  const t = useTranslations()
  const dismiss = useGuardedDismissal(handleOpenChange)

  const [reason, setReason] = useState<ReportReason | null>(null)
  const [note, setNote] = useState(() => reportExcerpt(initialNote))
  const [submitting, setSubmitting] = useState(false)
  const [success, setSuccess] = useState(false)
  const [inlineError, setInlineError] = useState<string | null>(null)
  const turnstile = useTurnstileToken('reports.create')

  const visibleReason = (reason === 'proof' ? canFlagForProof : canReportOrdinary) ? reason : null

  function handleOpenChange(v: boolean) {
    if (!v) {
      setSuccess(false)
      setReason(null)
      setNote(reportExcerpt(initialNote))
      setInlineError(null)
      turnstile.reset()
    }
    onOpenChange(v)
  }

  async function handleSubmit(e: React.SubmitEvent<HTMLFormElement>) {
    e.preventDefault()
    if (submitting || !visibleReason) return
    setInlineError(null)
    setSubmitting(true)
    let keepFormOpen = true
    try {
      await submitReport({
        entityType,
        entityId,
        reason: visibleReason,
        note: note.trim() || undefined,
        cf_turnstile_response: turnstile.token ?? undefined,
      })
      markReportSubmitted(viewerId, entityType, entityId, visibleReason === 'proof')
      keepFormOpen = false
      setSuccess(true)
    } catch (err) {
      if (err instanceof ApiError && err.status === 429) {
        toast.error(t('extracted.shared.reportDialog.youAreReportingTooOftenPlease_c85f5e99'))
      } else if (
        err instanceof ApiError &&
        (err.status === 404 ||
          err.status === 422 ||
          (err.status === 403 && visibleReason === 'proof'))
      ) {
        setInlineError(err.message)
      } else {
        setInlineError(
          signedOutMessageOr(
            err,
            t('extracted.shared.reportDialog.failedToSubmitReportPleaseTry_88dbc422'),
          ),
        )
      }
    } finally {
      if (keepFormOpen) {
        // The token was consumed by the backend's verification; get a fresh one
        // so the user can retry.
        turnstile.reset()
      }
      setSubmitting(false)
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={dismiss.handleOpenChange}
    >
      <DialogContent
        onFocusCapture={dismiss.handleFocusCapture}
        data-pw='report-dialog'
      >
        <DialogHeader>
          <DialogTitle>{t('extracted.shared.reportDialog.reportContent_daca1b66')}</DialogTitle>
          <DialogDescription className='sr-only'>
            {t('extracted.shared.reportDialog.selectAReasonAndOptionallyAdd_5a44e32e')}
          </DialogDescription>
        </DialogHeader>

        {success || (!canFlagForProof && !canReportOrdinary) ? (
          <p
            className='py-4 text-sm text-muted-foreground'
            data-pw='report-success-message'
          >
            {t('extracted.shared.reportDialog.reportSubmittedThankYouModeratorsWill_555866bf')}
          </p>
        ) : (
          <ReportDialogForm
            dismissal={dismiss.guard}
            entityType={entityType}
            reason={visibleReason}
            canReportOrdinary={canReportOrdinary}
            canFlagForProof={canFlagForProof}
            onSelectReason={setReason}
            note={note}
            onNoteChange={setNote}
            turnstile={turnstile}
            inlineError={inlineError}
            submitting={submitting}
            onCancel={() => handleOpenChange(false)}
            onSubmit={handleSubmit}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}
