'use client'
import { useEffect, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { useUiLocale } from '@/lib/i18n/ui-locale-context'
import { formatUtcDateTime } from '@ts-shared/utils/format'
import { useTranslations } from '@/lib/i18n/use-translations'
import { Button } from '@/components/ui/button'
import { PostProofHoldControls } from './post-proof-hold-controls'
import { PostProofReviewControls } from './post-proof-review-controls'
import { PostProofUploadControls } from './post-proof-upload-controls'
import onError, { onSuccess } from '@/lib/on-error'
import {
  downloadPostProof,
  getPostProof,
  removePostProof,
  verifyPostProof,
  type PostProofStatus,
} from '@/lib/api/client/post-proof'

// Laid out while loading, so the panel keeps its height and an open menu below it stays put.
const LOADING_STATUS: PostProofStatus = {
  hasProof: false,
  proofId: null,
  proofFacts: null,
  canVerify: false,
  proofRequestedUntil: null,
  proofVerified: false,
  legalHold: false,
}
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
  const [status, setStatus] = useState<PostProofStatus | null>(null)
  const [loading, setLoading] = useState(true)
  const [uploadFormKey, setUploadFormKey] = useState(0)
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
        if (!controller.signal.aborted) {
          setStatus(result)
          setLoading(false)
        }
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) {
          setLoading(false)
          setLoadError(true)
          onError(err, { fallback: t('shared.proof.loadFailed') })
        }
      })
    return () => controller.abort()
  }, [postId, revision, t])
  function reloadProof() {
    setLoading(true)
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
      setUploadFormKey(value => value + 1)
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
      // timer-allow: Release the temporary proof URL after download.
      setTimeout(() => URL.revokeObjectURL(url), 60_000)
    } catch (err) {
      onError(err, { fallback: t('shared.proof.loadFailed') })
    } finally {
      setBusy(false)
    }
  }
  if (loadError)
    return (
      <Button
        type='button'
        onClick={reloadProof}
      >
        {t('shared.proof.retryLoad')}
      </Button>
    )
  const shown = status ?? LOADING_STATUS
  const disabled = busy || refreshing || loading
  const factsMatch = renderedProofFacts !== null && shown.proofFacts === renderedProofFacts
  const reviewedProofId =
    factsMatch && downloaded?.facts === renderedProofFacts && downloaded.proofId === shown.proofId
      ? downloaded.proofId
      : null
  return (
    <section
      aria-label={t('shared.proof.heading')}
      className='space-y-2 border-t pt-4'
    >
      <h2 className='font-semibold'>{t('shared.proof.heading')}</h2>
      <p>{t('shared.proof.privacy')}</p>
      {shown.proofRequestedUntil && (
        <p>
          {t('shared.proof.requestedUntil', {
            deadline: formatUtcDateTime(shown.proofRequestedUntil, locale),
          })}
        </p>
      )}
      <p>
        {status === null ? (
          t('shared.proof.loading')
        ) : (
          <>
            {shown.hasProof ? t('shared.proof.attached') : t('shared.proof.none')}{' '}
            {shown.proofVerified ? t('shared.proof.verified') : ''}
          </>
        )}
      </p>
      {shown.legalHold && <p>{t('shared.proof.holdBlocks')}</p>}
      {isOwner && !shown.hasProof && (
        <PostProofUploadControls
          key={uploadFormKey}
          postId={postId}
          disabled={disabled}
          act={act}
        />
      )}
      {isOwner && shown.hasProof && !shown.legalHold && (
        <Button
          type='button'
          disabled={disabled}
          onClick={() => act(() => removePostProof(postId), t('shared.proof.removed'))}
        >
          {t('shared.proof.remove')}
        </Button>
      )}
      {isAdmin && shown.hasProof && (
        <PostProofReviewControls
          canVerify={shown.canVerify && !shown.proofVerified && !!shown.proofId}
          needsRefresh={!factsMatch}
          reviewedProofId={reviewedProofId}
          disabled={disabled}
          onDownload={download}
          onRefresh={refreshPost}
          onVerify={proofId =>
            act(() => verifyPostProof(postId, proofId), t('shared.proof.verified'))
          }
        />
      )}
      {isAdmin && (
        <PostProofHoldControls
          // Remount on a hold change, so a lifted hold's case reference never prefills the next.
          key={String(shown.legalHold)}
          postId={postId}
          legalHold={shown.legalHold}
          disabled={disabled}
          act={act}
        />
      )}
    </section>
  )
}
