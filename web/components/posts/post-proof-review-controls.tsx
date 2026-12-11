import { Button } from '@/components/ui/button'
import { useTranslations } from '@/lib/i18n/use-translations'

export function PostProofReviewControls({
  canVerify,
  needsRefresh,
  reviewedProofId,
  disabled,
  onDownload,
  onRefresh,
  onVerify,
}: {
  canVerify: boolean
  needsRefresh: boolean
  reviewedProofId: string | null
  disabled: boolean
  onDownload: () => Promise<void>
  onRefresh: () => void
  onVerify: (proofId: string) => Promise<void>
}) {
  const t = useTranslations()
  return (
    <div className='flex flex-wrap gap-2'>
      <Button
        type='button'
        disabled={disabled}
        onClick={onDownload}
      >
        {t('shared.proof.download')}
      </Button>
      {canVerify && (
        <Button
          type='button'
          disabled={disabled || !reviewedProofId}
          onClick={async () => {
            if (reviewedProofId) await onVerify(reviewedProofId)
          }}
        >
          {t('shared.proof.verify')}
        </Button>
      )}
      {canVerify && needsRefresh && (
        <Button
          type='button'
          variant='outline'
          disabled={disabled}
          onClick={onRefresh}
        >
          {t('shared.proof.refreshPostDetails')}
        </Button>
      )}
    </div>
  )
}
