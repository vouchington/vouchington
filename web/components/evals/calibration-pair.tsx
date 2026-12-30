import { Button } from '@/components/ui/button'
import type { Field, Report } from '@/lib/api/client/embedding-calibration'
import { CALIBRATION_PAIR_LABEL_KEYS } from '@/lib/i18n/code-labels/embedding-calibration'
import { useTranslations } from '@/lib/i18n/use-translations'

export function CalibrationPair({
  field,
  pair,
  decide,
}: {
  field: Field
  pair: Report['rows'][number]
  decide: (label: 'same' | 'different' | 'skip') => void
}) {
  const t = useTranslations()
  const search = field === 'search_distance'
  const sides = [
    {
      id: 'left',
      title: search ? t('evals.calibration.query') : t('evals.calibration.itemA'),
      text: pair.left_text,
    },
    {
      id: 'right',
      title: search ? t('evals.calibration.result') : t('evals.calibration.itemB'),
      text: pair.right_text,
    },
  ]
  return (
    <section className='space-y-3'>
      <div className='grid gap-3 sm:grid-cols-2'>
        {sides.map(side => (
          <article
            key={side.id}
            className='min-w-0 break-words rounded-md bg-muted p-4'
          >
            <h3 className='font-medium'>{side.title}</h3>
            {side.text || t('evals.calibration.untitled')}
          </article>
        ))}
      </div>
      <p>
        {t('evals.calibration.distance', { value: pair.distance.toFixed(4) })}{' '}
        {pair.hint === true && `· ${t('evals.calibration.startingSame')}`}
        {pair.hint === false && `· ${t('evals.calibration.startingDifferent')}`}
      </p>
      {search && <p>{t('evals.calibration.chooseSame')}</p>}
      <div className='flex flex-wrap gap-2'>
        {(['same', 'different', 'skip'] as const).map(label => (
          <Button
            key={label}
            variant='outline'
            onClick={() => decide(label)}
          >
            {t(CALIBRATION_PAIR_LABEL_KEYS[label])} (
            {{ same: 'S', different: 'D', skip: 'K' }[label]})
          </Button>
        ))}
      </div>
    </section>
  )
}
