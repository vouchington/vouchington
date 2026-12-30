import { codeLabel } from '@/lib/i18n/code-label'
import { EVAL_PRIORITY_LABEL_KEYS, EVAL_VERDICT_LABEL_KEYS } from '@/lib/i18n/code-labels/eval-run'
import { useTranslations } from '@/lib/i18n/use-translations'
import { armName } from './arm-name'
import { ArmResults } from './arm-results'
import { interval, percent } from './eval-rates'
import type { Detail, HistoryItem } from '@/types/evals'

export function Results({ detail, run }: { detail: Detail; run: HistoryItem }) {
  const t = useTranslations()
  const { score } = detail
  const names = score.arms.map((arm, i) =>
    armName(
      t,
      i,
      score.arms.length,
      run.arms.find(a => a.prompt_version_id === arm.promptVersionId)?.model,
    ),
  )
  return (
    <section className='space-y-4'>
      <div className='space-y-2 rounded-md border-2 p-4'>
        <p className='text-sm text-muted-foreground'>
          {score.pilot ? t('evals.pilot') : t('evals.fullRun')} ·{' '}
          {codeLabel(EVAL_VERDICT_LABEL_KEYS, score.verdict, t)}
        </p>
        <h3 className='text-2xl font-semibold'>
          {score.verdict === 'met' && t('evals.outcomeMet')}
          {score.verdict === 'missed' && t('evals.outcomeMissed')}
          {score.verdict === 'undecided' && t('evals.outcomeUndecided')}
        </h3>
        {score.pilot && <p className='max-w-prose'>{t('evals.pilotHelp')}</p>}
        <ul className='flex flex-wrap gap-x-4 gap-y-1'>
          {score.targets.map(
            target =>
              target.total > 0 && (
                <li key={target.priority}>
                  {t('evals.target', {
                    priority: codeLabel(EVAL_PRIORITY_LABEL_KEYS, target.priority, t),
                    met: target.met,
                    total: target.total,
                  })}
                </li>
              ),
          )}
        </ul>
        {score.gap && (
          <p>
            {t('evals.difference', {
              delta: percent(score.gap.difference),
              count: score.gap.cases,
              interval: interval(score.gap.credible95),
            })}
          </p>
        )}
      </div>
      {detail.failures.length > 0 && (
        <div className='rounded-md border border-destructive p-3 text-destructive wrap-anywhere'>
          <strong>{t('evals.attemptErrors')}</strong>
          {detail.failures.map(reason => (
            <p key={reason}>{reason}</p>
          ))}
        </div>
      )}
      <p className='max-w-prose text-sm text-muted-foreground'>{t('evals.intervalHelp')}</p>
      {score.arms.map((arm, i) => (
        <ArmResults
          key={arm.promptVersionId}
          arm={arm}
          name={names[i]!}
          detail={detail}
        />
      ))}
    </section>
  )
}
