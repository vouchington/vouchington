import { codeLabel } from '@/lib/i18n/code-label'
import { EVAL_PRIORITY_LABEL_KEYS, EVAL_VERDICT_LABEL_KEYS } from '@/lib/i18n/code-labels/eval-run'
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from '@/components/ui/table'
import { useTranslations } from '@/lib/i18n/use-translations'
import { getTopicDisplayTitle } from '@/lib/topics/display-name'
import { Stamp } from './display'
import type { Detail, HistoryItem } from '@/types/evals'

function percent(n: number) {
  return `${(n * 100).toFixed(1)}%`
}
function interval(i: { low: number; high: number }) {
  return `${percent(i.low)} – ${percent(i.high)}`
}

function topicTitle(topic: Detail['topicNames'][string] | undefined) {
  if (!topic?.topic_type) return topic?.name
  return getTopicDisplayTitle({ name: topic.name, topic_type: topic.topic_type })
}

export function Results({ detail, run }: { detail: Detail; run: HistoryItem }) {
  const t = useTranslations()
  const { score, versions, labels, topicNames } = detail
  return (
    <section className='space-y-4'>
      {detail.failures.length > 0 && (
        <div className='rounded-md border border-destructive p-3 text-destructive'>
          <strong>{t('evals.attemptErrors')}</strong>
          {detail.failures.map(reason => (
            <p key={reason}>{reason}</p>
          ))}
        </div>
      )}
      <h3 className='text-lg font-semibold'>
        {score.pilot ? t('evals.pilot') : t('evals.fullRun')} ·{' '}
        {codeLabel(EVAL_VERDICT_LABEL_KEYS, score.verdict, t)}
      </h3>
      <p>
        {score.targets
          .flatMap(target =>
            target.total
              ? [
                  t('evals.target', {
                    priority: codeLabel(EVAL_PRIORITY_LABEL_KEYS, target.priority, t),
                    met: target.met,
                    total: target.total,
                  }),
                ]
              : [],
          )
          .join(' · ')}
      </p>
      {score.gap && (
        <p>
          {t('evals.difference', {
            delta: percent(score.gap.difference),
            count: score.gap.cases,
            interval: interval(score.gap.credible95),
          })}
        </p>
      )}
      {score.arms.map((arm, i) => (
        <div
          className='space-y-2 overflow-x-auto'
          key={arm.promptVersionId}
        >
          <h4 className='font-medium'>
            {run.arms.find(a => a.prompt_version_id === arm.promptVersionId)?.model} ·{' '}
            {t('evals.arm', { number: i + 1 })} · <Stamp value={versions[arm.promptVersionId]!} />
          </h4>
          {arm.topics?.map(row => (
            <p key={row.topic}>
              {topicTitle(topicNames[row.topic]) ?? row.topic} · {t('evals.precision')}{' '}
              {row.precision === null ? '—' : percent(row.precision)} · {t('evals.recall')}{' '}
              {row.recall === null ? '—' : percent(row.recall)}
            </p>
          ))}
          {arm.rubric?.map(row => (
            <p key={`${row.source}:${row.rule}`}>
              {row.source === 'judge' ? t('evals.judge') : t('evals.automaticCheck')} ·{' '}
              {row.rule.replaceAll('_', ' ')} · {row.passed}/{row.total}
              {row.critical && <> · {t('evals.required')}</>}
            </p>
          ))}
          {arm.rates &&
            Object.entries(arm.rates).map(([name, r]) => (
              <p key={name}>
                {name} · {r.passes}/{r.attempts} · {percent(r.rate)}{' '}
                {t('evals.credible', { interval: interval(r.credible95) })}
              </p>
            ))}
          <Table
            scrollLabel={t('evals.arm', { number: i + 1 })}
            className='min-w-[36rem] text-left'
          >
            <caption className='text-left text-muted-foreground'>{t('evals.intervals')}</caption>
            <TableHeader>
              <TableRow>
                <TableHead>{t('evals.case')}</TableHead>
                <TableHead>{t('evals.priority')}</TableHead>
                <TableHead>{t('evals.verdict')}</TableHead>
                <TableHead>{t('evals.passed')}</TableHead>
                <TableHead>{t('evals.rateAndInterval')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {arm.cases.map((c, index) => (
                <TableRow
                  className='border-t'
                  key={c.id}
                >
                  <TableCell>
                    {index + 1} · {labels[c.id]}
                  </TableCell>
                  <TableCell>{codeLabel(EVAL_PRIORITY_LABEL_KEYS, c.priority, t)}</TableCell>
                  <TableCell>
                    {c.verdict
                      ? codeLabel(EVAL_VERDICT_LABEL_KEYS, c.verdict, t)
                      : t('evals.comparison')}
                  </TableCell>
                  <TableCell>
                    {c.passes}/{c.attempts}
                  </TableCell>
                  <TableCell>
                    {c.measurement
                      ? `${percent(c.measurement.rate)} (${interval(c.measurement.confidence95)})`
                      : c.outcomeDependent
                        ? t('evals.earlyStop')
                        : t('evals.incomplete')}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ))}
    </section>
  )
}
