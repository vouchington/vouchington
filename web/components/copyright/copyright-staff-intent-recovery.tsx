'use client'

import { Button } from '@/components/ui/button'
import { useTranslations } from '@/lib/i18n/use-translations'
import {
  replayCopyrightActionIntent,
  replayCopyrightDeliveryIntent,
} from '@/lib/api/client/copyright-notices'
import type { CopyrightStaffQueueItem } from '@/types/copyright-notices'
import {
  copyrightActionIntentLabel,
  copyrightDeliveryChannelLabel,
  copyrightDeliveryKindLabel,
} from './copyright-staff-labels'
import type { SubmitRecovery } from './copyright-staff-review-buttons'

export function CopyrightStaffIntentRecovery({
  notice,
  pending,
  submitRecovery,
}: {
  notice: CopyrightStaffQueueItem
  pending: boolean
  submitRecovery: SubmitRecovery
}) {
  const t = useTranslations()
  const failedActions = notice.action_intents.filter(intent => intent.state === 'failed')
  const failedDeliveries = notice.delivery_intents.filter(intent => intent.state === 'failed')
  const bouncedDeliveries = notice.delivery_intents.filter(intent => intent.state === 'bounced')
  if (failedActions.length + failedDeliveries.length + bouncedDeliveries.length === 0) return null
  return (
    <section className='space-y-2'>
      <h3 className='font-medium'>Delivery failures</h3>
      {failedActions.map(intent => {
        const target = notice.targets.find(candidate => candidate.id === intent.target_id)
        const actionLabel = copyrightActionIntentLabel(intent.action, t)
        const actionFailureSummary = intent.failure_message
          ? t('copyright.staff.intentRecovery.actionFailedWithReason', {
              action: actionLabel,
              reason: intent.failure_message,
            })
          : t('copyright.staff.intentRecovery.actionFailed', { action: actionLabel })
        return (
          <RecoveryRow
            key={intent.id}
            pending={pending}
            retry={() => replayCopyrightActionIntent(notice.id, intent.id)}
            success='Media action queued again.'
            submitRecovery={submitRecovery}
          >
            {actionFailureSummary}{' '}
            {target ? (
              <a
                href={target.hosted_use_url}
                target='_blank'
                rel='noopener noreferrer'
                className='break-all underline'
              >
                {target.hosted_use_url}
              </a>
            ) : (
              'Original hosted use unavailable.'
            )}
          </RecoveryRow>
        )
      })}
      {failedDeliveries.map(intent => (
        <RecoveryRow
          key={intent.id}
          pending={pending}
          retry={() => replayCopyrightDeliveryIntent(notice.id, intent.id)}
          success='Notice delivery queued again.'
          submitRecovery={submitRecovery}
        >
          {t('copyright.staff.intentRecovery.deliveryFailed', {
            channel: copyrightDeliveryChannelLabel(intent.channel, t),
            kind: copyrightDeliveryKindLabel(intent.delivery_kind, t),
            count: intent.delivery_attempt_count,
          })}
        </RecoveryRow>
      ))}
      {bouncedDeliveries.map(intent => (
        <p
          className='text-sm text-destructive'
          key={intent.id}
        >
          {t('copyright.staff.intentRecovery.deliveryBounced', {
            channel: copyrightDeliveryChannelLabel(intent.channel, t),
            kind: copyrightDeliveryKindLabel(intent.delivery_kind, t),
          })}
        </p>
      ))}
    </section>
  )
}

function RecoveryRow({
  children,
  pending,
  retry,
  submitRecovery,
  success,
}: {
  children: React.ReactNode
  pending: boolean
  retry: () => Promise<unknown>
  submitRecovery: SubmitRecovery
  success: string
}) {
  return (
    <div className='flex flex-wrap items-center justify-between gap-2 text-sm'>
      <span className='min-w-0 [overflow-wrap:anywhere]'>{children}</span>
      <Button
        data-pw='copyright-staff-case-detail-retry'
        disabled={pending}
        onClick={() => submitRecovery(retry, success)}
      >
        Retry
      </Button>
    </div>
  )
}
