import { useTranslations } from '@/lib/i18n/use-translations'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Input } from '@/components/ui/input'
import { getFormText } from '@/lib/form-data'
import type { Curve, Point } from '@/types/evals'

function Plot({ points, name }: { points: Point[]; name: string }) {
  if (!points.length) return null
  return (
    <figure>
      <figcaption>{name} bound · precision by recall</figcaption>
      <svg
        viewBox='-8 -8 116 116'
        className='w-48'
        role='img'
        aria-label={`${name} precision and recall`}
      >
        <path
          d='M0 0V100H100'
          fill='none'
          stroke='currentColor'
        />
        <polyline
          points={points.map(p => `${100 * p.recall},${100 * (1 - p.precision)}`).join(' ')}
          fill='none'
          stroke='currentColor'
          strokeWidth='1.5'
        />
        {points.map(p => (
          <circle
            key={p.threshold}
            cx={100 * p.recall}
            cy={100 * (1 - p.precision)}
            r='2'
            fill='currentColor'
          >
            <title>
              Threshold {p.threshold} · precision {p.correct}/{p.predicted} · recall {p.correct}/
              {p.relevant}
            </title>
          </circle>
        ))}
      </svg>
      <details>
        <summary>View counts</summary>
        <div className='max-h-48 overflow-auto'>
          {points.map(p => (
            <p key={p.threshold}>
              {p.threshold} · precision {p.correct}/{p.predicted} · recall{' '}
              {p.relevant ? `${p.correct}/${p.relevant}` : 'unavailable'}
            </p>
          ))}
        </div>
      </details>
    </figure>
  )
}
export function Calibration({
  curve,
  apply,
}: {
  curve: Curve
  apply?: (candidate: string) => void
}) {
  const t = useTranslations()
  if (curve.reason === 'incomplete_sample')
    return <p>Some cases are missing from this run. Run the suite again to calibrate thresholds.</p>
  return (
    <section className='space-y-3'>
      <h3 className='font-semibold'>Thresholds · minimum precision {curve.precisionFloor}</h3>
      <div className='flex flex-wrap gap-8'>
        <Plot
          points={curve.lower}
          name='Lower'
        />
        <Plot
          points={curve.upper}
          name='Upper'
        />
      </div>
      {curve.suggestion ? (
        <>
          <p>
            {curve.suggestion.upper === null ? (
              <>
                {t('evals.lowerThreshold')} · {curve.suggestion.lower}
              </>
            ) : (
              <>
                Suggested bounds · {curve.suggestion.lower} to {curve.suggestion.upper}
              </>
            )}
          </p>
          {apply && (
            // Not `action=`: React resets an action form even when the apply fails.
            <form
              onSubmit={event => {
                event.preventDefault()
                const data = new FormData(event.currentTarget)
                apply((getFormText(data, 'candidate') ?? '').trim())
              }}
            >
              <Label>
                Candidate ID{' '}
                <Input
                  name='candidate'
                  required
                />
              </Label>
              <Button type='submit'>Apply suggested threshold</Button>
            </form>
          )}
        </>
      ) : (
        <p>
          {curve.reason === 'bounds_cross'
            ? 'The bounds overlap at this precision.'
            : 'More graded production-equivalent examples are needed.'}
        </p>
      )}
    </section>
  )
}
