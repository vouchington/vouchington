import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useTranslations } from '@/lib/i18n/use-translations'
import { uploadPostProof } from '@/lib/api/client/post-proof'
import { POST_PROOF_FILE_ACCEPT, postProofFileRejection } from '@/lib/posts/proof-file'

/** The author's proof file picker. The parent remounts it (by key) to clear it after an action succeeds. */
export function PostProofUploadControls({
  postId,
  disabled,
  act,
}: {
  postId: string
  disabled: boolean
  act: (action: () => Promise<void>, message: string) => Promise<void>
}) {
  const t = useTranslations()
  const [file, setFile] = useState<File | null>(null)
  const proofRejection = file === null ? null : postProofFileRejection(file)
  return (
    <div className='space-y-2'>
      <Label htmlFor={`proof-${postId}`}>{t('shared.proof.fileLabel')}</Label>
      <Input
        id={`proof-${postId}`}
        type='file'
        accept={POST_PROOF_FILE_ACCEPT}
        onChange={event => setFile(event.target.files?.[0] ?? null)}
      />
      {proofRejection !== null && <p role='alert'>{t('shared.proof.invalidFile')}</p>}
      <Button
        type='button'
        disabled={disabled || file === null || proofRejection !== null}
        onClick={async () => {
          if (file) await act(() => uploadPostProof(postId, file), t('shared.proof.uploaded'))
        }}
      >
        {t('shared.proof.upload')}
      </Button>
    </div>
  )
}
