'use client'

import { Button } from '@/components/ui/button'
import type { ImportResult } from '@/lib/api/client/import-export'
import { IMPORT_FAILURE_REASONS } from '@/lib/api/client/import-failures'
import { useTranslations } from '@/lib/i18n/use-translations'

export function ImportFailuresList({
  failures,
  onPutBack,
}: {
  failures: ImportResult[]
  onPutBack: () => void
}) {
  const t = useTranslations()
  if (failures.length === 0) return null
  return (
    <section
      className='space-y-3 rounded-md border p-4'
      data-pw='import-failures'
    >
      <h3 className='text-sm font-medium'>{t('shared.importResult.failedTitle')}</h3>
      <ul className='max-h-80 space-y-2 overflow-y-auto'>
        {failures.map(failure => (
          <li
            key={failure.id ?? failure.input}
            className='text-sm'
          >
            <p className='wrap-anywhere'>{failure.input}</p>
            <p className='text-muted-foreground'>
              {t(IMPORT_FAILURE_REASONS[failure.error_code ?? 'IMPORT_FAILED'])}
            </p>
          </li>
        ))}
      </ul>
      <Button
        type='button'
        variant='outline'
        size='sm'
        onClick={onPutBack}
        data-pw='import-failures-put-back'
      >
        {t('shared.importResult.putBack')}
      </Button>
    </section>
  )
}
