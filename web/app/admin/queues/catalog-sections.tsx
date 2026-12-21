'use client'

import { use, useState } from 'react'
import {
  triggerBackfill,
  triggerScheduledJob,
  type Backfill,
  type ScheduledJob,
} from '@/lib/api/client/mq'
import type { SectionResult } from './queues-model'
import { useSections } from './use-queue-sections'
import onError, { onSuccess } from '@/lib/on-error'
import { BackfillTriggerDialog } from './backfill-trigger-dialog'
import { BackfillsTable } from './backfills-table'
import { ScheduledJobTriggerDialog } from './scheduled-job-trigger-dialog'
import { ScheduledJobsTable } from './scheduled-jobs-table'
import { ScheduledJobsErrorAlert } from './scheduled-jobs-load-state'
import { useTranslations } from '@/lib/i18n/use-translations'

type Jobs = { jobs: ScheduledJob[] }
type Backfills = { backfills: Backfill[] }

export function JobsSection({ initial }: { initial: Promise<SectionResult<Jobs>> }) {
  const t = useTranslations()
  const { jobs, counts } = useSections()
  const result = jobs.result ?? use(initial)
  const [pendingJob, setPendingJob] = useState<ScheduledJob | null>(null)
  const [actionLoading, setActionLoading] = useState<Record<string, boolean>>({})
  async function handleTrigger(job: ScheduledJob) {
    setActionLoading(previous => ({ ...previous, [job.id]: true }))
    jobs.invalidate()
    counts.invalidate()
    try {
      await triggerScheduledJob(job.id)
      onSuccess(
        t('extracted.queues.page.jobDescriptionTriggered_6a310e54', {
          description: job.description,
        }),
      )
    } catch (err) {
      onError(err, {
        fallback: t('extracted.queues.page.failedToTriggerDescription_f09acb12', {
          description: job.description,
        }),
        tags: { form: 'admin-job-trigger' },
      })
    } finally {
      setActionLoading(previous => ({ ...previous, [job.id]: false }))
    }
  }

  async function confirmTrigger() {
    if (!pendingJob) return
    setPendingJob(null)
    await handleTrigger(pendingJob)
  }

  return (
    <>
      {!result.data && (
        <div className='mb-6'>
          <ScheduledJobsErrorAlert
            error={result.error || t('extracted.queues.page.failedToLoadScheduledJobs_196d47c6')}
            title={t('extracted.queues.scheduledJobsLoadState.errorLoadingScheduledJobs_4c9bba2c')}
          />
        </div>
      )}
      <ScheduledJobsTable
        actionLoading={actionLoading}
        jobs={result.data?.jobs ?? []}
        onPendingJobChange={setPendingJob}
      />
      <ScheduledJobTriggerDialog
        onConfirm={confirmTrigger}
        onPendingJobChange={setPendingJob}
        pendingJob={pendingJob}
      />
    </>
  )
}

export function BackfillsSection({ initial }: { initial: Promise<SectionResult<Backfills>> }) {
  const t = useTranslations()
  const { backfills, counts } = useSections()
  const result = backfills.result ?? use(initial)
  const [pendingBackfill, setPendingBackfill] = useState<Backfill | null>(null)
  const [actionLoading, setActionLoading] = useState<Record<string, boolean>>({})
  async function handleTriggerBackfill(backfill: Backfill) {
    setActionLoading(previous => ({ ...previous, [backfill.id]: true }))
    backfills.invalidate()
    counts.invalidate()
    try {
      await triggerBackfill(backfill.id)
      onSuccess(
        t('extracted.queues.page.backfillDescriptionEnqueued_f822b605', {
          description: backfill.description,
        }),
      )
    } catch (err) {
      onError(err, {
        fallback: t('extracted.queues.page.failedToTriggerBackfillDescription_677e1efb', {
          description: backfill.description,
        }),
        tags: { form: 'admin-backfill-trigger' },
      })
    } finally {
      setActionLoading(previous => ({ ...previous, [backfill.id]: false }))
    }
  }

  async function confirmTriggerBackfill() {
    if (!pendingBackfill) return
    setPendingBackfill(null)
    await handleTriggerBackfill(pendingBackfill)
  }

  if (!result.data)
    return (
      <div className='mt-8'>
        <ScheduledJobsErrorAlert
          title={t('extracted.queues.backfillsTable.backfills_a48b0e52')}
          error={result.error || 'Failed to load backfills'}
        />
      </div>
    )
  if (!result.data.backfills.length) return null
  return (
    <div className='mt-8'>
      <BackfillsTable
        actionLoading={actionLoading}
        backfills={result.data.backfills}
        onPendingBackfillChange={setPendingBackfill}
      />
      <BackfillTriggerDialog
        onConfirm={confirmTriggerBackfill}
        onPendingBackfillChange={setPendingBackfill}
        pendingBackfill={pendingBackfill}
      />
    </div>
  )
}
