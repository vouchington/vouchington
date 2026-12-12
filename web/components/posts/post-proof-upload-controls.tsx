import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useTranslations } from '@/lib/i18n/use-translations'
import { uploadPostProof } from '@/lib/api/client/post-proof'
import { PROOF_ACCEPT, validateProofFile } from '@/lib/api/client/post-proof-file'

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
  const invalidFile = validateProofFile(file) !== null
  return (
    <div className='space-y-2'>
      <Label htmlFor={`proof-${postId}`}>{t('shared.proof.fileLabel')}</Label>
      <Input
        id={`proof-${postId}`}
        type='file'
        accept={PROOF_ACCEPT}
        onChange={event => setFile(event.target.files?.[0] ?? null)}
      />
      {invalidFile && <p role='alert'>{t('shared.proof.invalidFile')}</p>}
      <Button
        type='button'
        disabled={disabled || !file || invalidFile}
        onClick={async () => {
          if (file) await act(() => uploadPostProof(postId, file), t('shared.proof.uploaded'))
        }}
      >
        {t('shared.proof.upload')}
      </Button>
    </div>
  )
}
