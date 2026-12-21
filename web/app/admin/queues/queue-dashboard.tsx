'use client'

import { useCallback, useReducer, useRef } from 'react'
import onError, { onSuccess } from '@/lib/on-error'
import {
  fetchQueues,
  fetchBackfills,
  fetchScheduledJobs,
  triggerBackfill,
  triggerScheduledJob,
  type Backfill,
  type ScheduledJob,
} from '@/lib/api/client/mq'
import { AiAgentsSection } from './ai-agents-section'
import { QueueDomainsSection } from './queue-domains-section'
import { BackfillTriggerDialog } from './backfill-trigger-dialog'
import { BackfillsTable } from './backfills-table'
import { ScheduledJobTriggerDialog } from './scheduled-job-trigger-dialog'
import { ScheduledJobsHeader } from './scheduled-jobs-header'
import { ScheduledJobsTable } from './scheduled-jobs-table'
import { ScheduledJobsErrorAlert } from './scheduled-jobs-load-state'
import { useTranslations } from '@/lib/i18n/use-translations'
import { type QueueSnapshot, queuesPageReducer, loadQueueSnapshot } from './queues-model'

import { QueueActivity } from './queue-activity'

export function QueueDashboard({ initial }: { initial: QueueSnapshot }) {
  const t = useTranslations()
  const [state, dispatch] = useReducer(queuesPageReducer, {
    actionLoading: {},
    pendingJob: null,
    pendingBackfill: null,
    ...initial,
    loading: false,
  })
  const countsRevision = useRef(0)
  const loadDataPendingRef = useRef(false)

  const loadData = useCallback(async () => {
    if (loadDataPendingRef.current) return
    loadDataPendingRef.current = true
    dispatch({ loading: true })
    try {
      const revision = countsRevision.current
      const { queues, loadedAt, ...catalog } = await loadQueueSnapshot(
        fetchScheduledJobs(),
        fetchBackfills(),
        fetchQueues(),
        t('extracted.queues.page.failedToLoadScheduledJobs_196d47c6'),
      )
      // A live update received during Refresh owns the counts, even if Live is now off.
      dispatch(revision === countsRevision.current ? { ...catalog, queues, loadedAt } : catalog)
    } finally {
      loadDataPendingRef.current = false
      dispatch({ loading: false })
    }
  }, [t])

  async function handleTrigger(job: ScheduledJob) {
    dispatch(s => ({ actionLoading: { ...s.actionLoading, [job.id]: true } }))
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
      dispatch(s => ({ actionLoading: { ...s.actionLoading, [job.id]: false } }))
    }
  }

  async function confirmTrigger() {
    if (!state.pendingJob) return
    const job = state.pendingJob
    dispatch({ pendingJob: null })
    await handleTrigger(job)
  }

  async function handleTriggerBackfill(backfill: Backfill) {
    dispatch(s => ({ actionLoading: { ...s.actionLoading, [backfill.id]: true } }))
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
      dispatch(s => ({ actionLoading: { ...s.actionLoading, [backfill.id]: false } }))
    }
  }

  async function confirmTriggerBackfill() {
    if (!state.pendingBackfill) return
    const backfill = state.pendingBackfill
    dispatch({ pendingBackfill: null })
    await handleTriggerBackfill(backfill)
  }

  return (
    <div>
      <ScheduledJobsHeader
        loading={state.loading}
        onRefresh={loadData}
      />

      <QueueActivity
        onCounts={queues => {
          countsRevision.current++
          dispatch({ queues, loadedAt: new Date().toISOString() })
        }}
        queues={state.queues}
        loadedAt={state.loadedAt}
      />
      {state.jobsError && (
        <div className='mb-6'>
          <ScheduledJobsErrorAlert
            error={state.jobsError}
            title={t('extracted.queues.scheduledJobsLoadState.errorLoadingScheduledJobs_4c9bba2c')}
          />
        </div>
      )}

      <ScheduledJobsTable
        actionLoading={state.actionLoading}
        jobs={state.jobs}
        onPendingJobChange={j => dispatch({ pendingJob: j })}
      />
      <ScheduledJobTriggerDialog
        onConfirm={confirmTrigger}
        onPendingJobChange={j => dispatch({ pendingJob: j })}
        pendingJob={state.pendingJob}
      />

      {state.backfills === null ? (
        <div className='mt-8'>
          <ScheduledJobsErrorAlert
            title={t('extracted.queues.backfillsTable.backfills_a48b0e52')}
            error={state.backfillsError ?? 'Failed to load backfills'}
          />
        </div>
      ) : (
        state.backfills.length > 0 && (
          <div className='mt-8'>
            <BackfillsTable
              actionLoading={state.actionLoading}
              backfills={state.backfills}
              onPendingBackfillChange={b => dispatch({ pendingBackfill: b })}
            />
            <BackfillTriggerDialog
              onConfirm={confirmTriggerBackfill}
              onPendingBackfillChange={b => dispatch({ pendingBackfill: b })}
              pendingBackfill={state.pendingBackfill}
            />
          </div>
        )
      )}

      <AiAgentsSection />
      <QueueDomainsSection />
    </div>
  )
}
