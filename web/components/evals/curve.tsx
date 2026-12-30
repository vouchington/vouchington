import { useTranslations } from '@/lib/i18n/use-translations'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Input } from '@/components/ui/input'
import { getFormText } from '@/lib/form-data'
import type { Curve, Point } from '@/types/evals'

function Plot({ points, bound }: { points: Point[]; bound: 'lower' | 'upper' }) {
  const t = useTranslations()
  if (!points.length) return null
  const title =
    bound === 'lower' ? t('evals.calibration.lowerPlot') : t('evals.calibration.upperPlot')
  const counts = (p: Point) =>
    t('evals.calibration.counts', {
      threshold: String(p.threshold),
      precision: `${p.correct}/${p.predicted}`,
      recall: p.relevant ? `${p.correct}/${p.relevant}` : t('evals.calibration.notAvailable'),
    })
  return (
    <figure>
      <figcaption>{title}</figcaption>
      <svg
        viewBox='-8 -8 116 116'
        className='w-48'
        role='img'
        aria-label={title}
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
            <title>{counts(p)}</title>
          </circle>
        ))}
      </svg>
      <details>
        <summary>{t('evals.calibration.viewCounts')}</summary>
        <div className='max-h-48 overflow-auto'>
          {points.map(p => (
            <p key={p.threshold}>{counts(p)}</p>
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
  if (curve.reason === 'incomplete_sample') return <p>{t('evals.calibration.missingCases')}</p>
  return (
    <section className='space-y-3'>
      <h3 className='font-semibold'>
        {t('evals.calibration.thresholdsTitle', { value: String(curve.precisionFloor) })}
      </h3>
      <div className='flex flex-wrap gap-8'>
        <Plot
          points={curve.lower}
          bound='lower'
        />
        <Plot
          points={curve.upper}
          bound='upper'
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
                {t('evals.calibration.bounds', {
                  lower: String(curve.suggestion.lower),
                  upper: String(curve.suggestion.upper),
                })}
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
                {t('evals.calibration.candidateId')}{' '}
                <Input
                  name='candidate'
                  required
                />
              </Label>
              <Button type='submit'>{t('evals.calibration.applyBounds')}</Button>
            </form>
          )}
        </>
      ) : (
        <p>
          {curve.reason === 'bounds_cross'
            ? t('evals.calibration.boundsCross')
            : t('evals.calibration.moreExamples')}
        </p>
      )}
    </section>
  )
}
