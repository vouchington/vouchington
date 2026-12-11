import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useTranslations } from '@/lib/i18n/use-translations'
import { liftPostProofHold, placePostProofHold } from '@/lib/api/client/post-proof'

export function PostProofHoldControls({
  postId,
  legalHold,
  disabled,
  act,
}: {
  postId: string
  legalHold: boolean
  disabled: boolean
  act: (action: () => Promise<void>, message: string) => Promise<void>
}) {
  const t = useTranslations()
  const [caseReference, setCaseReference] = useState('')
  return (
    <div className='space-y-2'>
      {!legalHold && (
        <>
          <Label htmlFor={`proof-hold-case-${postId}`}>{t('shared.proof.holdCaseReference')}</Label>
          <Input
            id={`proof-hold-case-${postId}`}
            value={caseReference}
            maxLength={500}
            onChange={event => setCaseReference(event.target.value)}
          />
        </>
      )}
      <Button
        type='button'
        disabled={disabled || (!legalHold && !caseReference.trim())}
        onClick={() =>
          act(
            () =>
              legalHold
                ? liftPostProofHold(postId)
                : placePostProofHold(postId, caseReference.trim()),
            legalHold ? t('shared.proof.holdLifted') : t('shared.proof.holdPlaced'),
          )
        }
      >
        {legalHold ? t('shared.proof.liftHold') : t('shared.proof.placeHold')}
      </Button>
    </div>
  )
}
