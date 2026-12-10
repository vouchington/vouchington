'use client'

import { Badge } from '@/components/ui/badge'
import { useTranslations } from '@/lib/i18n/use-translations'

export function ProofVerifiedBadge() {
  const t = useTranslations()
  return <Badge variant='outline'>{t('shared.proof.verified')}</Badge>
}
