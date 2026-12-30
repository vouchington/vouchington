import { Label } from '@/components/ui/label'
import { NativeSelect } from '@/components/ui/select'
import { useState } from 'react'
import type { Field, Point, Report } from '@/lib/api/client/embedding-calibration'
import { useTranslations } from '@/lib/i18n/use-translations'

function percent(value: number) {
  return `${(100 * value).toFixed(1)}%`
}
function measurement(value: Point['precision'], missing: string) {
  return value
    ? `${percent(value.rate)} (${percent(value.confidence95.low)}–${percent(value.confidence95.high)})`
    : missing
}
export function EmbeddingCurve({ field, data }: { field: Field; data: Report }) {
  const t = useTranslations()
  const missing = t('evals.calibration.notAvailable')
  const [selected, setSelected] = useState<number | null>(null)
  const point =
    data.points.find(p => p.threshold === selected) ??
    data.points.find(p => p.threshold === data.current)!
  const similarity = field.endsWith('_similarity')
  const x = (value: number) => value * (similarity ? 600 : 300) + 10
  const errors = data.rows.filter(row => {
    if (row.stale || !row.label || row.label === 'skip') return false
    const passes =
      field === 'spam_similarity'
        ? row.distance <= 1 - point.threshold
        : similarity
          ? 1 - row.distance >= point.threshold
          : row.distance < point.threshold
    return (row.label === 'same') !== (passes && (!data.limit || row.rank <= data.limit))
  })
  return (
    <section className='space-y-3'>
      <h3 className='font-semibold'>
        {similarity ? t('evals.calibration.curveSimilarity') : t('evals.calibration.curveDistance')}
      </h3>
      <p>{t('evals.calibration.sampleScope')}</p>
      <p>
        <span className='text-blue-600 dark:text-blue-400'>{t('evals.precision')}</span> ·{' '}
        <span className='text-emerald-700 dark:text-emerald-400'>{t('evals.recall')}</span> ·{' '}
        {t('evals.calibration.lines')}
      </p>
      <svg
        viewBox='0 0 620 178'
        className='w-full max-w-3xl'
        role='img'
        aria-label={t('evals.calibration.chooseThreshold')}
      >
        <path
          d='M10 10 V150 H610'
          stroke='currentColor'
          fill='none'
        />
        <text
          x='10'
          y='172'
          fill='currentColor'
        >
          0
        </text>
        <text
          x='600'
          y='172'
          fill='currentColor'
        >
          {similarity ? 1 : 2}
        </text>
        <line
          x1={x(data.current)}
          x2={x(data.current)}
          y1='10'
          y2='150'
          stroke='currentColor'
        />
        {data.suggestion && (
          <line
            x1={x(data.suggestion.threshold)}
            x2={x(data.suggestion.threshold)}
            y1='10'
            y2='150'
            stroke='currentColor'
            strokeDasharray='4 4'
          />
        )}
        {(['precision', 'recall'] as const).map(metric => (
          <g
            key={metric}
            className={
              metric === 'precision'
                ? 'text-blue-600 dark:text-blue-400'
                : 'text-emerald-700 dark:text-emerald-400'
            }
          >
            <polyline
              fill='none'
              stroke='currentColor'
              strokeWidth='2'
              points={data.points
                .flatMap(p =>
                  p[metric] ? [`${x(p.threshold)},${150 - 140 * p[metric].rate}`] : [],
                )
                .join(' ')}
            />
            {data.points.map(
              p =>
                p[metric] && (
                  <circle
                    key={p.threshold}
                    cx={x(p.threshold)}
                    cy={150 - 140 * p[metric].rate}
                    r={point === p ? 5 : 3}
                    fill='currentColor'
                    className='cursor-pointer'
                    onClick={() => setSelected(p.threshold)}
                  >
                    <title>
                      {metric === 'precision' ? t('evals.precision') : t('evals.recall')} ·{' '}
                      {p.threshold}
                    </title>
                  </circle>
                ),
            )}
          </g>
        ))}
      </svg>
      <Label>
        {t('evals.calibration.inspect')}{' '}
        <NativeSelect
          value={point.threshold}
          onChange={event => setSelected(Number(event.target.value))}
        >
          {data.points.map(p => (
            <option key={p.threshold}>{p.threshold}</option>
          ))}
        </NativeSelect>
      </Label>
      <p>
        {t('evals.precision')} {point.correct}/{point.predicted} ·{' '}
        {measurement(point.precision, missing)} · {t('evals.recall')} {point.correct}/
        {point.relevant} · {measurement(point.recall, missing)} · {t('evals.calibration.intervals')}
      </p>
      {data.limit && (
        <p>
          {t('evals.calibration.missed', {
            limit: String(data.limit),
            byLimit: String(point.missedLimit),
            byThreshold: String(point.missedThreshold),
          })}
        </p>
      )}
      {field === 'search_distance' && (
        <p>
          {t('evals.calibration.topResults', {
            limit: String(data.limit),
            found: data.topK === null ? missing : percent(data.topK),
            cleared: point.cleared === null ? missing : percent(point.cleared),
          })}
        </p>
      )}
      <h4>{t('evals.calibration.errors', { count: String(errors.length) })}</h4>
      <ul>
        {errors.map(row => (
          <li
            className='break-words border-t py-2'
            key={row.id}
          >
            {row.label === 'different' && t('evals.calibration.falseMatch')}
            {row.label !== 'different' &&
              (data.limit && row.rank > data.limit
                ? t('evals.calibration.missedByLimit')
                : t('evals.calibration.missedByThreshold'))}{' '}
            · {row.left_text} / {row.right_text}
          </li>
        ))}
      </ul>
    </section>
  )
}
