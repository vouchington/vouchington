import { Alert, AlertDescription } from '@/components/ui/alert'
import type { CopyrightTargetLookupReason } from '@/lib/api/client/copyright-target-lookup-error'
import { useTranslations } from '@/lib/i18n/use-translations'

/**
 * Shown after a failed hosted-material lookup. Each reason has its own copy, so a claimant is
 * never told a link is wrong when the page exists. The designated agent route stays in the hint.
 */
export function CopyrightTargetLookupFailure({ reason }: { reason: CopyrightTargetLookupReason }) {
  const t = useTranslations()
  switch (reason) {
    case 'invalid-url':
      return (
        <Alert
          variant='destructive'
          data-pw='copyright-target-invalid-url'
        >
          <AlertDescription>{t('copyright.targetLookup.invalidUrl')}</AlertDescription>
        </Alert>
      )
    case 'not-found':
      return (
        <Alert
          variant='destructive'
          data-pw='copyright-target-not-found'
        >
          <AlertDescription>{t('copyright.targetLookup.notFound')}</AlertDescription>
        </Alert>
      )
    case 'no-images':
      return (
        <Alert
          variant='destructive'
          data-pw='copyright-target-no-images'
        >
          <AlertDescription>{t('copyright.targetLookup.noImages')}</AlertDescription>
        </Alert>
      )
    case 'wrong-surface':
      return (
        <Alert variant='destructive'>
          <AlertDescription>{t('copyright.targetLookup.wrongSurface')}</AlertDescription>
        </Alert>
      )
    case 'wrong-kind':
      return (
        <Alert variant='destructive'>
          <AlertDescription>{t('copyright.targetLookup.wrongKind')}</AlertDescription>
        </Alert>
      )
    case 'unavailable':
      return (
        <Alert
          variant='destructive'
          data-pw='copyright-target-unavailable'
        >
          <AlertDescription>{t('copyright.targetLookup.unavailable')}</AlertDescription>
        </Alert>
      )
  }
}
