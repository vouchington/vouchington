'use client'

import { RefreshCw, RotateCcw, Trash2 } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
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
import { setReportedPostClearance } from '@/lib/api/client/admin'
import { useTranslations } from '@/lib/i18n/use-translations'
import onError, { onSuccess } from '@/lib/on-error'

import type { AdminModerationReportCluster } from './reports-client-types'

type PostAction = 'remove' | 'restore'

/**
 * Site staff remove or restore the reported post through its clearance. The decision is audited
 * against the report it came from. Distinct from the administrator-only hard delete.
 */
export function ReportClusterStaffPostActions({
  disabled,
  cluster,
}: {
  disabled: boolean
  cluster: AdminModerationReportCluster
}) {
  const t = useTranslations()
  const router = useRouter()
  const [loading, setLoading] = useState<PostAction | null>(null)
  const [isRefreshing, startRefreshTransition] = useTransition()

  const reportId = cluster.reports[0]?.id
  const postId = cluster.entity_id

  function run(action: PostAction) {
    if (!reportId) return
    setLoading(action)
    startRefreshTransition(async () => {
      try {
        await setReportedPostClearance(
          postId,
          action === 'remove' ? 'rejected' : 'approved',
          reportId,
        )
        onSuccess(
          action === 'remove'
            ? t('extracted.admin.reportClusterStaffPostActions.postRemoved_efaf5f53')
            : t('extracted.admin.reportClusterStaffPostActions.postRestored_65b670b6'),
        )
        router.refresh()
      } catch (err) {
        onError(err, {
          fallback:
            action === 'remove'
              ? t('extracted.admin.reportClusterStaffPostActions.couldNotRemoveThePost_102e9db3')
              : t('extracted.admin.reportClusterStaffPostActions.couldNotRestoreThePost_573c4dd7'),
        })
      } finally {
        setLoading(null)
      }
    })
  }

  if (cluster.entity_type !== 'post' || !reportId) return null
  const busy = disabled || isRefreshing
  const removeLabel = t('extracted.admin.reportClusterStaffPostActions.removePost_ba7fe415')
  const restoreLabel = t('extracted.admin.reportClusterStaffPostActions.restorePost_9ace48e6')
  return (
    <>
      <AlertDialog>
        <AlertDialogTrigger asChild>
          <Button
            data-pw='report-cluster-staff-remove-post'
            size='touchSm'
            variant='destructive'
            disabled={busy}
          >
            {loading === 'remove' ? (
              <RefreshCw className='size-4 animate-spin' />
            ) : (
              <Trash2 className='size-4' />
            )}
            {removeLabel}
          </Button>
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{removeLabel}</AlertDialogTitle>
            <AlertDialogDescription>
              {t(
                'extracted.admin.reportClusterStaffPostActions.thisRemovesThePostFromPublic_ad2557f6',
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>
              {t('extracted.admin.reportClusterActions.cancel_19766ed6')}
            </AlertDialogCancel>
            <AlertDialogAction
              data-pw='report-cluster-staff-remove-post-confirm'
              onClick={() => run('remove')}
            >
              {removeLabel}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog>
        <AlertDialogTrigger asChild>
          <Button
            data-pw='report-cluster-staff-restore-post'
            size='touchSm'
            variant='outline'
            disabled={busy}
          >
            {loading === 'restore' ? (
              <RefreshCw className='size-4 animate-spin' />
            ) : (
              <RotateCcw className='size-4' />
            )}
            {restoreLabel}
          </Button>
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{restoreLabel}</AlertDialogTitle>
            <AlertDialogDescription>
              {t(
                'extracted.admin.reportClusterStaffPostActions.thisApprovesThePostAgainArchived_4fa1e7a4',
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>
              {t('extracted.admin.reportClusterActions.cancel_19766ed6')}
            </AlertDialogCancel>
            <AlertDialogAction
              data-pw='report-cluster-staff-restore-post-confirm'
              onClick={() => run('restore')}
            >
              {restoreLabel}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
