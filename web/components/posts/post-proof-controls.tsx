'use client'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useEffect, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { useUiLocale } from '@/lib/i18n/ui-locale-context'
import { formatUtcDateTime } from '@ts-shared/utils/format'
import { useTranslations } from '@/lib/i18n/use-translations'
import { Button } from '@/components/ui/button'
import { PostProofHoldControls } from './post-proof-hold-controls'
import { PostProofReviewControls } from './post-proof-review-controls'
import onError, { onSuccess } from '@/lib/on-error'
import {
  downloadPostProof,
  getPostProof,
  removePostProof,
  uploadPostProof,
  verifyPostProof,
  type PostProofStatus,
} from '@/lib/api/client/post-proof'
export function PostProofControls({
  postId,
  isOwner,
  isAdmin,
  renderedProofFacts,
}: {
  postId: string
  isOwner: boolean
  isAdmin: boolean
  renderedProofFacts: string | null
}) {
  const t = useTranslations()
  const locale = useUiLocale()
  const router = useRouter()
  const [refreshing, startTransition] = useTransition()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [status, setStatus] = useState<PostProofStatus | null>(null)
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [loadError, setLoadError] = useState(false)
  const [revision, setRevision] = useState(0)
  const [downloaded, setDownloaded] = useState<{ proofId: string; facts: string | null } | null>(
    null,
  )
  useEffect(() => {
    const controller = new AbortController()
    getPostProof(postId, controller.signal)
      .then(result => {
        if (!controller.signal.aborted) setStatus(result)
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) {
          setLoadError(true)
          onError(err, { fallback: t('shared.proof.loadFailed') })
        }
      })
    return () => controller.abort()
  }, [postId, revision, t])
  function reloadProof() {
    setStatus(null)
    setLoadError(false)
    setRevision(value => value + 1)
  }
  function refreshPost() {
    setDownloaded(null)
    reloadProof()
    startTransition(() => router.refresh())
  }
  async function act(action: () => Promise<void>, message: string) {
    setBusy(true)
    try {
      await action()
      onSuccess(message)
      setFile(null)
      if (fileInputRef.current) fileInputRef.current.value = ''
      refreshPost()
    } catch (err) {
      onError(err, { fallback: t('shared.proof.updateFailed') })
      setDownloaded(null)
      reloadProof()
    } finally {
      setBusy(false)
    }
  }
  async function download() {
    setBusy(true)
    try {
      setDownloaded(null)
      const { file: blob, filename, proofId } = await downloadPostProof(postId)
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = filename
      link.click()
      setDownloaded({ proofId, facts: renderedProofFacts })
      if (proofId !== status?.proofId) reloadProof()
      setTimeout(() => URL.revokeObjectURL(url), 60_000)
    } catch (err) {
      onError(err, { fallback: t('shared.proof.loadFailed') })
    } finally {
      setBusy(false)
    }
  }
  const invalidFile =
    file !== null &&
    (file.size === 0 ||
      file.size > 1024 * 1024 ||
      !['image/png', 'image/jpeg', 'application/pdf'].includes(file.type))
  if (loadError)
    return (
      <Button
        type='button'
        onClick={reloadProof}
      >
        {t('shared.proof.retryLoad')}
      </Button>
    )
  if (!status) return <p>{t('shared.proof.loading')}</p>
  const factsMatch = renderedProofFacts !== null && status.proofFacts === renderedProofFacts
  const reviewedProofId =
    factsMatch && downloaded?.facts === renderedProofFacts && downloaded.proofId === status.proofId
      ? downloaded.proofId
      : null
  return (
    <section
      aria-label={t('shared.proof.heading')}
      className='space-y-2 border-t pt-4'
    >
      <h2 className='font-semibold'>{t('shared.proof.heading')}</h2>
      <p>{t('shared.proof.privacy')}</p>
      {status.proofRequestedUntil && (
        <p>
          {t('shared.proof.requestedUntil', {
            deadline: formatUtcDateTime(status.proofRequestedUntil, locale),
          })}
        </p>
      )}
      <p>
        {status.hasProof ? t('shared.proof.attached') : t('shared.proof.none')}{' '}
        {status.proofVerified ? t('shared.proof.verified') : ''}
      </p>
      {status.legalHold && <p>{t('shared.proof.holdBlocks')}</p>}
      {isOwner && !status.hasProof && (
        <div className='space-y-2'>
          <Label htmlFor={`proof-${postId}`}>{t('shared.proof.fileLabel')}</Label>
          <Input
            id={`proof-${postId}`}
            ref={fileInputRef}
            type='file'
            accept='image/png,image/jpeg,application/pdf'
            onChange={event => setFile(event.target.files?.[0] ?? null)}
          />
          {invalidFile && <p role='alert'>{t('shared.proof.invalidFile')}</p>}
          <Button
            type='button'
            disabled={busy || refreshing || !file || invalidFile}
            onClick={async () => {
              if (file) await act(() => uploadPostProof(postId, file), t('shared.proof.uploaded'))
            }}
          >
            {t('shared.proof.upload')}
          </Button>
        </div>
      )}
      {isOwner && status.hasProof && !status.legalHold && (
        <Button
          type='button'
          disabled={busy || refreshing}
          onClick={() => act(() => removePostProof(postId), t('shared.proof.removed'))}
        >
          {t('shared.proof.remove')}
        </Button>
      )}
      {isAdmin && status.hasProof && (
        <PostProofReviewControls
          canVerify={status.canVerify && !status.proofVerified && !!status.proofId}
          needsRefresh={!factsMatch}
          reviewedProofId={reviewedProofId}
          disabled={busy || refreshing}
          onDownload={download}
          onRefresh={refreshPost}
          onVerify={proofId =>
            act(() => verifyPostProof(postId, proofId), t('shared.proof.verified'))
          }
        />
      )}
      {isAdmin && (
        <PostProofHoldControls
          postId={postId}
          legalHold={status.legalHold}
          disabled={busy || refreshing}
          act={act}
        />
      )}
    </section>
  )
}
