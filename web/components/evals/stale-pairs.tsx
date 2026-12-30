import type { Report } from '@/lib/api/client/embedding-calibration'
import { useTranslations } from '@/lib/i18n/use-translations'

export function StalePairs({ rows }: { rows: Report['rows'] }) {
  const t = useTranslations()
  const stale = rows.filter(row => row.stale)
  if (!stale.length) return null
  return (
    <details>
      <summary>{t('evals.calibration.stale')}</summary>
      <ul>
        {stale.map(row => (
          <li
            key={row.id}
            className='break-words'
          >
            {row.left_text || t('evals.calibration.untitled')} ·{' '}
            {row.right_text || t('evals.calibration.untitled')}
          </li>
        ))}
      </ul>
    </details>
  )
}
