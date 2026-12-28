'use client'

import { useTranslations } from '@/lib/i18n/use-translations'

export function TopicClaimEvidence({ evidence }: { evidence: string }) {
  const t = useTranslations()
  return (
    <div className='rounded bg-muted p-2'>
      <p className='mb-1 text-xs font-medium'>
        {t('extracted.admin.topicClaimReview.evidence_e56d5168')}
      </p>
      <p
        lang=''
        dir='auto'
        className='whitespace-pre-wrap text-sm'
      >
        {evidence}
      </p>
    </div>
  )
}
