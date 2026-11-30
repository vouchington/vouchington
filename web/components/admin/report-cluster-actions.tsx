'use client'

import { Check, RefreshCw, Trash2, X } from 'lucide-react'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/lib/i18n/use-translations'

export function ReportClusterActions({
  disabled,
  loadingAction,
  canRemoveTarget,
  hasPendingReports,
  isPartialReportSet,
  onDismiss,
  onRemoveTarget,
  onReview,
}: {
  disabled: boolean
  loadingAction: 'dismiss' | 'remove' | 'review' | null
  canRemoveTarget: boolean
  hasPendingReports: boolean
  isPartialReportSet: boolean
  onDismiss: () => void
  onRemoveTarget: () => void
  onReview: () => void
}) {
  const t = useTranslations()
  if (!hasPendingReports) return null
  const reviewLabel = isPartialReportSet
    ? t('extracted.admin.reportClusterActions.reviewLoaded_0038d8d1')
    : t('extracted.admin.reportClusterActions.reviewAll_d05163fa')
  const dismissLabel = isPartialReportSet
    ? t('extracted.admin.reportClusterActions.dismissLoaded_c207068e')
    : t('extracted.admin.reportClusterActions.dismissAll_97fac9e5')
  return (
    <div className='flex flex-wrap gap-2'>
      <AlertDialog>
        <AlertDialogTrigger asChild>
          <Button
            data-pw='report-cluster-actions-review-loaded'
            size='touchSm'
            disabled={disabled}
          >
            {loadingAction === 'review' ? (
              <RefreshCw className='size-4 animate-spin' />
            ) : (
              <Check className='size-4' />
            )}
            {reviewLabel}
          </Button>
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{reviewLabel}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('extracted.admin.reportClusterActions.thisMarksTheReportsAsReviewedAnd_8c421881')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>
              {t('extracted.admin.reportClusterActions.cancel_19766ed6')}
            </AlertDialogCancel>
            <AlertDialogAction
              data-pw='report-cluster-actions-review-confirm'
              onClick={onReview}
            >
              {reviewLabel}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog>
        <AlertDialogTrigger asChild>
          <Button
            data-pw='report-cluster-actions-dismiss-loaded'
            size='touchSm'
            variant='outline'
            disabled={disabled}
          >
            {loadingAction === 'dismiss' ? (
              <RefreshCw className='size-4 animate-spin' />
            ) : (
              <X className='size-4' />
            )}
            {dismissLabel}
          </Button>
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{dismissLabel}</AlertDialogTitle>
            <AlertDialogDescription>
              {t(
                'extracted.admin.reportClusterActions.thisDismissesTheReportsAndRemovesThem_f1b0ec5f',
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>
              {t('extracted.admin.reportClusterActions.cancel_19766ed6')}
            </AlertDialogCancel>
            <AlertDialogAction
              data-pw='report-cluster-actions-dismiss-confirm'
              onClick={onDismiss}
            >
              {dismissLabel}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {canRemoveTarget ? (
        <Button
          data-pw='report-cluster-actions-remove-target'
          size='touchSm'
          variant='destructive'
          disabled={disabled}
          onClick={onRemoveTarget}
        >
          {loadingAction === 'remove' ? (
            <RefreshCw className='size-4 animate-spin' />
          ) : (
            <Trash2 className='size-4' />
          )}
          {t('extracted.admin.reportClusterActions.removeTarget_efdbbceb')}
        </Button>
      ) : null}
    </div>
  )
}
