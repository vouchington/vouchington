import { Button } from '@/components/ui/button'
import type { Report } from '@/lib/api/client/embedding-calibration'
import { codeLabel } from '@/lib/i18n/code-label'
import { CALIBRATION_PAIR_LABEL_KEYS } from '@/lib/i18n/code-labels/embedding-calibration'
import { useTranslations } from '@/lib/i18n/use-translations'

export function LabelReview({
  rows,
  editing,
  edit,
}: {
  rows: Report['rows']
  editing: string
  edit: (id: string) => void
}) {
  const t = useTranslations()
  const title = (text: string | null) => text?.slice(0, 40) ?? t('evals.calibration.untitled')
  return (
    <details>
      <summary className='cursor-pointer'>{t('evals.calibration.review')}</summary>
      <div className='max-h-48 overflow-y-auto'>
        <Button
          variant='outline'
          onClick={() => edit('')}
        >
          {t('evals.calibration.nextPair')}
        </Button>
        {rows.map(
          row =>
            row.label &&
            !row.stale && (
              <Button
                variant='ghost'
                key={row.id}
                aria-pressed={editing === row.id}
                className='block h-auto w-full whitespace-normal break-words border-b p-2 text-left aria-pressed:bg-muted'
                onClick={() => edit(row.id)}
              >
                {codeLabel(CALIBRATION_PAIR_LABEL_KEYS, row.label as 'same', t)} ·{' '}
                {title(row.left_text)} / {title(row.right_text)}
              </Button>
            ),
        )}
      </div>
    </details>
  )
}
