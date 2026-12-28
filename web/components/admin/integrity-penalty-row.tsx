'use client'

import Link from 'next/link'
import { AlertCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { useActionFocus } from '@vouchington/react-focus'
import { useUiLocale } from '@/lib/i18n/ui-locale-context'
import { useTranslations } from '@/lib/i18n/use-translations'
import { createUserPathname } from '@/lib/links/entity-href'
import { formatUtcDate } from '@ts-shared/utils/format'
import { getUserLabel } from '@/lib/users/user-helpers'
import type {
  IntegrityPenaltiesState,
  IntegrityPenaltyRecord,
  IntegrityPenaltyStatus,
} from './use-integrity-penalties'

interface IntegrityPenaltyRowProps<P extends IntegrityPenaltyRecord> {
  initialStatus: IntegrityPenaltyStatus
  penalty: P
  runAction: ReturnType<typeof useActionFocus>['runAction']
  state: IntegrityPenaltiesState<P>
}

export function IntegrityPenaltyRow<P extends IntegrityPenaltyRecord>({
  initialStatus,
  penalty,
  runAction,
  state,
}: IntegrityPenaltyRowProps<P>) {
  const t = useTranslations()
  const uiLocale = useUiLocale()
  const knownReason =
    penalty.reason === 'mass_report_campaign'
      ? t('extracted.flags.integrityPenalties.massReportCampaign_2ce35627')
      : penalty.reason
  const sourceFlagType =
    penalty.source_flag_type === 'mass_report_suspected'
      ? t('extracted.flags.integrityActions.massReportSuspected_cc227ce2')
      : t('extracted.flags.integrityPenalties.notAvailable_89f46cc0')
  const isActive = penalty.revoked_at === null
  const canRevoke = isActive && initialStatus !== 'revoked'
  const isReconciling = !!state.reconciliationRequired[penalty.id]
  const userLabel = getUserLabel(
    {
      id: penalty.user_id,
      username: penalty.user_username,
      display_account: { name: penalty.user_display_name },
      is_deleted: penalty.user_is_deleted ?? undefined,
    },
    t,
  )
  const creatorLabel = getUserLabel(
    {
      id: penalty.created_by_id ?? undefined,
      username: penalty.creator_username,
      display_account: { name: penalty.creator_display_name },
      is_deleted: penalty.creator_is_deleted ?? undefined,
    },
    t,
  )
  const revokerLabel = getUserLabel(
    {
      id: penalty.revoked_by_id ?? undefined,
      username: penalty.revoker_username,
      display_account: { name: penalty.revoker_display_name },
      is_deleted: penalty.revoker_is_deleted ?? undefined,
    },
    t,
  )
  return (
    <tr
      className='align-top hover:bg-muted/50'
      data-integrity-penalty-id={penalty.id}
      data-focus-row={penalty.id}
      // A second press on Confirm revoke must be the person's own, so the focus stops at the row.
      data-focus-return={canRevoke && !state.confirming[penalty.id] ? undefined : true}
      tabIndex={-1}
    >
      <td className='px-4 py-4 text-sm'>
        {penalty.user_username ? (
          <Link
            href={createUserPathname(penalty.user_username)}
            prefetch={false}
            className='text-link hover:underline'
          >
            {userLabel}
          </Link>
        ) : (
          <span>{userLabel}</span>
        )}
      </td>
      <td className='px-4 py-4 text-sm text-foreground'>{knownReason}</td>
      <td className='px-4 py-4 text-sm text-muted-foreground'>{sourceFlagType}</td>
      <td className='px-4 py-4 text-sm text-muted-foreground'>
        <time dateTime={penalty.created_at}>{formatUtcDate(penalty.created_at, uiLocale)}</time>
        {penalty.created_by_id && penalty.creator_username ? (
          <div>
            <Link
              href={createUserPathname(penalty.creator_username)}
              prefetch={false}
              className='text-link hover:underline'
            >
              {t('extracted.flags.integrityPenalties.byActor_3cba3612', {
                actor: creatorLabel,
              })}
            </Link>
          </div>
        ) : penalty.created_by_id ? (
          <div>{creatorLabel}</div>
        ) : null}
      </td>
      <td className='px-4 py-4 text-sm'>
        <span className={isActive ? 'text-foreground' : 'text-muted-foreground'}>
          {isActive
            ? t('extracted.flags.integrityPenalties.active_8bb00d32')
            : t('extracted.flags.integrityPenalties.revoked_3321829a')}
        </span>
        {penalty.revoked_at ? (
          <div className='text-xs text-muted-foreground'>
            <time dateTime={penalty.revoked_at}>{formatUtcDate(penalty.revoked_at, uiLocale)}</time>
            {penalty.revoked_by_id && penalty.revoker_username ? (
              <div>
                <Link
                  href={createUserPathname(penalty.revoker_username)}
                  prefetch={false}
                  className='text-link hover:underline'
                >
                  {t('extracted.flags.integrityPenalties.byActor_3cba3612', {
                    actor: revokerLabel,
                  })}
                </Link>
              </div>
            ) : penalty.revoked_by_id ? (
              <div>{revokerLabel}</div>
            ) : null}
          </div>
        ) : null}
      </td>
      <td className='px-4 py-4 text-sm'>
        {canRevoke ? (
          <Button
            variant={state.confirming[penalty.id] ? 'destructive' : 'outline'}
            size='touchSm'
            disabled={isReconciling || !!state.actionLoading[penalty.id]}
            data-focus-action='revoke'
            data-pw='report-integrity-penalty-revoke'
            onClick={() => {
              void runAction(penalty.id, 'revoke', () => state.revokeWithConfirmation(penalty.id))
            }}
          >
            {state.actionLoading[penalty.id]
              ? t('extracted.flags.integrityPenalties.loading_521e3674')
              : state.confirming[penalty.id]
                ? t('extracted.flags.integrityPenalties.confirmRevoke_3ec93b2c')
                : t('extracted.flags.integrityPenalties.revoke_ec2f3e37')}
          </Button>
        ) : null}
        {isReconciling ? (
          <div data-pw='report-integrity-penalty-reconciliation'>
            <Button
              data-focus-action='reconcile'
              data-pw='integrity-penalty-row-reconcile'
              variant='outline'
              size='touchSm'
              onClick={() => {
                void runAction(penalty.id, 'reconcile', () => state.reconcile(penalty.id))
              }}
            >
              {t('extracted.flags.integrityPenalties.reconcile_75147bb1')}
            </Button>
          </div>
        ) : null}
        {state.actionErrors[penalty.id] ? (
          <p
            role='alert'
            className='mt-2 flex max-w-64 items-start gap-1 text-xs text-destructive'
          >
            <AlertCircle className='mt-0.5 h-3 w-3 shrink-0' />
            {state.actionErrors[penalty.id]}
          </p>
        ) : null}
      </td>
    </tr>
  )
}
