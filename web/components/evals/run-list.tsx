import { codeLabel } from '@/lib/i18n/code-label'
import {
  EVAL_RUN_STATUS_LABEL_KEYS,
  EVAL_VERDICT_LABEL_KEYS,
} from '@/lib/i18n/code-labels/eval-run'
import { useTranslations } from '@/lib/i18n/use-translations'
import { TimeAgo } from '@/components/shared/time-ago'
import { Button } from '@/components/ui/button'
import { Status } from './display'
import type { HistoryItem } from '@/types/evals'

export function RunList({
  runs,
  selected,
  show,
}: {
  runs: HistoryItem[]
  selected: string | undefined
  show: (run: HistoryItem) => void
}) {
  const t = useTranslations()
  return (
    <ul
      aria-label={t('evals.runHistory')}
      className='rounded-md border'
    >
      {runs.map(run => {
        const kindLabel = run.attempts_per_arm === 1 ? t('evals.pilot') : t('evals.fullRun')
        return (
          <li
            key={run.id}
            className={`grid gap-1 border-t p-3 text-sm first:border-t-0 ${selected === run.id ? 'bg-muted' : ''}`}
          >
            <div className='flex flex-wrap items-center gap-x-3 gap-y-1'>
              <Button
                type='button'
                variant='link'
                className='h-auto p-0 font-semibold text-foreground'
                aria-label={`${kindLabel} · ${codeLabel(EVAL_RUN_STATUS_LABEL_KEYS, run.status, t)}`}
                onClick={() => show(run)}
              >
                {kindLabel}
              </Button>
              <Status value={run.status} />
              <span>
                {t('evals.verdict')}: {codeLabel(EVAL_VERDICT_LABEL_KEYS, run.verdict, t)}
              </span>
              <span className='text-muted-foreground'>
                <TimeAgo date={run.created_at} />
              </span>
            </div>
            <p className='text-muted-foreground wrap-anywhere'>
              {run.arms.map(arm => arm.model).join(' / ')}
              {run.judge_model && ` · ${t('evals.judge')} · ${run.judge_model}`}
            </p>
          </li>
        )
      })}
    </ul>
  )
}
