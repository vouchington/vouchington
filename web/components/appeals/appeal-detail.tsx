'use client'

import { focusIfLost } from '@/lib/focus/focus-if-lost'
import { codeLabel } from '@/lib/i18n/code-label'
import { RefreshCw, Send, X, CheckCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import {
  canResolveModerationAppealAction,
  type ModerationAppeal,
  type ModerationAppealAction,
  type ModerationAppealViewerRole,
} from '@/types/appeals'
import { CaseAiRecommendation } from '@/components/moderation/case-cells'
import { CASE_ACTION_LABEL_KEYS } from '@/lib/i18n/code-labels/case-action'
import { useTranslations } from '@/lib/i18n/use-translations'
import { getUserLabel } from '@/lib/users/user-helpers'

export interface AppealDetailActions {
  viewerRole: ModerationAppealViewerRole
  disabled: boolean
  onEdit: (id: string, publicResponse: string) => void
  onApprove: (id: string) => void
  onSend: (id: string) => void
  onRerunAI: (id: string) => void
  onResolve: (id: string, action: ModerationAppealAction) => void
}

/** The appeal reason and original decision that the list row leaves out. */
function AppealReason({ appeal }: { appeal: ModerationAppeal }) {
  const t = useTranslations()
  const decision = appeal.staff_context?.original_decision
  return (
    <div className='space-y-1 text-xs'>
      {appeal.appeal_reason ? <p>{appeal.appeal_reason}</p> : null}
      {decision?.internal_reason ? (
        <p className='text-muted-foreground'>{decision.internal_reason}</p>
      ) : null}
      {decision?.actor ? (
        <p className='text-muted-foreground'>
          {getUserLabel(
            {
              id: decision.actor.id,
              username: decision.actor.username,
              display_account: { name: decision.actor.verified_display_name },
              is_deleted: decision.actor.is_deleted,
            },
            t,
          )}
        </p>
      ) : null}
    </div>
  )
}

export function AppealDetail({
  appeal,
  viewerRole,
  disabled,
  onEdit,
  onApprove,
  onSend,
  onRerunAI,
  onResolve,
}: { appeal: ModerationAppeal } & AppealDetailActions) {
  const t = useTranslations()
  const isPending = appeal.status === 'pending'
  const canModerate = viewerRole === 'administrator' || viewerRole === 'moderator'
  const canRerun = canModerate && isPending && !appeal.approved_at && !appeal.sent_at
  const canApprove =
    canModerate &&
    isPending &&
    appeal.public_response?.trim() &&
    !appeal.approved_at &&
    !appeal.sent_at
  const canSend =
    canModerate && Boolean(appeal.approved_at && !appeal.sent_at && appeal.public_response?.trim())
  const canAccept = canResolveModerationAppealAction(appeal, 'accept', viewerRole)
  const canReduce = canResolveModerationAppealAction(appeal, 'reduce', viewerRole)
  const canDeny = canResolveModerationAppealAction(appeal, 'deny', viewerRole)

  return (
    <section
      className='space-y-4'
      data-pw='appeal-detail'
      aria-label={t('extracted.appeals.appealRow.review_aff0766a')}
      tabIndex={-1}
      ref={focusIfLost}
    >
      <AppealReason appeal={appeal} />
      <div className='space-y-1'>
        <CaseAiRecommendation
          hasDraft={Boolean(appeal.ai_public_response)}
          action={appeal.recommended_action}
        />
        {appeal.ai_public_response ? <p className='text-xs'>{appeal.ai_public_response}</p> : null}
      </div>
      {isPending ? (
        <>
          <Textarea // ast-grep-ignore: web-textarea-form-needs-unsaved-guard -- AppealsClient guards all response drafts even while closed
            value={appeal.public_response ?? ''}
            onChange={e => onEdit(appeal.id, e.target.value)}
            placeholder={t('extracted.appeals.appealRow.editThePublicResponse_3f07d3cb')}
            rows={5}
            className='md:text-xs'
            disabled={disabled || Boolean(appeal.approved_at || appeal.sent_at)}
            data-pw='appeal-public-response'
          />
          <div className='flex flex-wrap gap-1'>
            <Button
              data-pw='appeal-row-re-run-ai'
              size='touchSm'
              variant='outline'
              disabled={disabled || !canRerun}
              onClick={() => onRerunAI(appeal.id)}
              title={t('extracted.appeals.appealRow.reRunAi_35984122')}
            >
              <RefreshCw className='size-3' />
            </Button>
            <Button
              size='touchSm'
              disabled={disabled || !canApprove}
              onClick={() => onApprove(appeal.id)}
              data-pw='appeal-approve'
            >
              {t('extracted.appeals.appealRow.approve_6007acbe')}
            </Button>
            <Button
              size='touchSm'
              disabled={disabled || !canSend}
              onClick={() => onSend(appeal.id)}
              data-pw='appeal-send'
            >
              <Send className='mr-1 size-3' />
              {t('extracted.appeals.appealRow.send_f6f4688f')}
            </Button>
            <Button
              size='touchSm'
              variant='outline'
              disabled={disabled || !canAccept}
              onClick={() => onResolve(appeal.id, 'accept')}
              data-pw='appeal-accept'
            >
              <CheckCircle className='mr-1 size-3' />
              {t('extracted.appeals.appealRow.accept_89713b9c')}
            </Button>
            <Button
              size='touchSm'
              variant='outline'
              disabled={disabled || !canReduce}
              onClick={() => onResolve(appeal.id, 'reduce')}
              data-pw='appeal-reduce'
            >
              {t('extracted.appeals.appealRow.reduce_42412678')}
            </Button>
            <Button
              size='touchSm'
              variant='outline'
              disabled={disabled || !canDeny}
              onClick={() => onResolve(appeal.id, 'deny')}
              data-pw='appeal-deny'
            >
              <X className='mr-1 size-3' />
              {t('extracted.appeals.appealRow.deny_05a2d733')}
            </Button>
          </div>
        </>
      ) : (
        <p className='text-xs'>
          {appeal.public_response ??
            (appeal.resolution_action
              ? codeLabel(CASE_ACTION_LABEL_KEYS, appeal.resolution_action, t)
              : '—')}
        </p>
      )}
    </section>
  )
}
