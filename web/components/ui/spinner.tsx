'use client'

import { Loader2Icon } from 'lucide-react'
import * as React from 'react'

import { useTranslations } from '@/lib/i18n/use-translations'
import { cn } from '@/lib/utils'

function Spinner({ className, ...props }: React.ComponentProps<'svg'>) {
  const t = useTranslations()
  return (
    <Loader2Icon
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- shadcn spinner is an svg status indicator; output names a form result.
      role='status'
      aria-label={t('extracted.flags.integrityPenalties.loading_521e3674')}
      data-pw='spinner'
      className={cn('size-4 animate-spin', className)}
      {...props}
    />
  )
}

export { Spinner }
