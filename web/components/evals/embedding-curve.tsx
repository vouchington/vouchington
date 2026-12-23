import { Label } from '@/components/ui/label'
import { NativeSelect } from '@/components/ui/select'
import { useState } from 'react'
import type { Field, Point, Report } from '@/lib/api/client/embedding-calibration'

function percent(value: number | null) {
  return value === null ? 'N/A' : `${(100 * value).toFixed(1)}%`
}
function measurement(value: Point['precision']) {
  return value
    ? `${percent(value.rate)} (${percent(value.confidence95.low)}–${percent(value.confidence95.high)})`
    : 'N/A'
}
export function EmbeddingCurve({ field, data }: { field: Field; data: Report }) {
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
        Sample precision and recall across {similarity ? 'similarity' : 'distance'} thresholds
      </h3>
      <p>
        Rates and suggestions describe this {data.rateScope} only. Performance across all pairs may
        differ.
      </p>
      <p>
        <span className='text-blue-600 dark:text-blue-400'>Precision</span> ·{' '}
        <span className='text-emerald-700 dark:text-emerald-400'>Recall</span> · Solid line marks
        current · Dashed line marks suggestion
      </p>
      <svg
        viewBox='0 0 620 178'
        className='w-full max-w-3xl'
        role='img'
        aria-label='Choose a threshold'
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
                      {metric} at {p.threshold}
                    </title>
                  </circle>
                ),
            )}
          </g>
        ))}
      </svg>
      <Label>
        Inspect threshold{' '}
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
        Precision {point.correct}/{point.predicted} · {measurement(point.precision)} · Recall{' '}
        {point.correct}/{point.relevant} · {measurement(point.recall)} · 95% intervals
      </p>
      {data.limit && (
        <p>
          Missed by the limit ({data.limit}) · {point.missedLimit} · Missed by the threshold ·{' '}
          {point.missedThreshold}
        </p>
      )}
      {field === 'search_distance' && (
        <p>
          Expected results in top {data.limit} · {percent(data.topK)} · Results clearing cutoff ·{' '}
          {percent(point.cleared)}
        </p>
      )}
      <h4>Errors ({errors.length})</h4>
      <ul>
        {errors.map(row => (
          <li
            className='break-words border-t py-2'
            key={row.id}
          >
            {row.label === 'different'
              ? 'False match'
              : data.limit && row.rank > data.limit
                ? 'Missed by limit'
                : 'Missed by threshold'}{' '}
            · {row.left_text} / {row.right_text}
          </li>
        ))}
      </ul>
    </section>
  )
}
