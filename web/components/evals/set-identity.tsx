import { useTranslations } from '@/lib/i18n/use-translations'
import type { Suite } from '@/types/evals'
import { Stamp } from './display'

/** What tells two sets of the same type apart: when each was made and the end of its id. */
export function SetIdentity({ suite }: { suite: Pick<Suite, 'id' | 'created_at'> }) {
  const t = useTranslations()
  return (
    <p className='flex flex-wrap items-baseline gap-x-3 text-sm text-muted-foreground'>
      <span>
        {t('evals.createdAt')} <Stamp value={suite.created_at} />
      </span>
      <span>{t('evals.setId', { id: suite.id.slice(-4) })}</span>
    </p>
  )
}
