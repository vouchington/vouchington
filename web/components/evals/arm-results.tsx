import { codeLabel } from '@/lib/i18n/code-label'
import { EVAL_PRIORITY_LABEL_KEYS, EVAL_VERDICT_LABEL_KEYS } from '@/lib/i18n/code-labels/eval-run'
import { useTranslations } from '@/lib/i18n/use-translations'
import { getTopicDisplayTitle } from '@/lib/topics/display-name'
import { Badge } from '@/components/ui/badge'
import { Stamp } from './display'
import { interval, percent } from './eval-rates'
import type { Detail } from '@/types/evals'

function topicTitle(topic: Detail['topicNames'][string] | undefined) {
  if (!topic?.topic_type) return topic?.name
  return getTopicDisplayTitle({ name: topic.name, topic_type: topic.topic_type })
}

export function ArmResults({
  arm,
  name,
  detail,
}: {
  arm: Detail['score']['arms'][number]
  name: string
  detail: Detail
}) {
  const t = useTranslations()
  const { versions, labels, topicNames } = detail
  const rates = arm.rates
  return (
    <div className='space-y-3 wrap-anywhere'>
      <h4 className='font-medium'>
        {name} · {t('evals.promptSaved')} <Stamp value={versions[arm.promptVersionId]!} />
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
      {rates && (
        <dl className='grid gap-2 sm:grid-cols-2'>
          {(['plain', 'weighted'] as const).map(weighting => (
            <div
              key={weighting}
              className='rounded-md bg-muted p-3'
            >
              <dt className='text-sm text-muted-foreground'>
                {weighting === 'plain' ? t('evals.ratePlain') : t('evals.rateWeighted')}
              </dt>
              <dd>
                {rates[weighting].passes}/{rates[weighting].attempts} ·{' '}
                {percent(rates[weighting].rate)}{' '}
                {t('evals.credible', { interval: interval(rates[weighting].credible95) })}
              </dd>
            </div>
          ))}
        </dl>
      )}
      <p className='text-sm text-muted-foreground'>{t('evals.intervals')}</p>
      <ol
        aria-label={name}
        className='rounded-md border'
      >
        {arm.cases.map((c, index) => (
          <li
            key={c.id}
            className='grid gap-1 border-t p-3 first:border-t-0'
          >
            <p>
              {index + 1} · {labels[c.id]}
            </p>
            <div className='flex flex-wrap items-center gap-2 text-sm'>
              <Badge variant={c.verdict === 'missed' ? 'destructive' : 'secondary'}>
                {c.verdict
                  ? codeLabel(EVAL_VERDICT_LABEL_KEYS, c.verdict, t)
                  : t('evals.comparison')}
              </Badge>
              <Badge variant='outline'>{codeLabel(EVAL_PRIORITY_LABEL_KEYS, c.priority, t)}</Badge>
              <span>
                {t('evals.passed')} {c.passes}/{c.attempts}
              </span>
              <span>
                {c.measurement
                  ? `${percent(c.measurement.rate)} (${interval(c.measurement.confidence95)})`
                  : c.outcomeDependent
                    ? t('evals.earlyStop')
                    : t('evals.incomplete')}
              </span>
            </div>
          </li>
        ))}
      </ol>
    </div>
  )
}
