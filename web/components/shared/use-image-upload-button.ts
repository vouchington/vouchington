'use client'

import { ImageUnavailableError } from '@/lib/api/client/image-upload-errors'
import type { Translator } from '@ts-shared/ui-messages'
import { useTranslations } from '@/lib/i18n/use-translations'
import { useEffect, useRef, useState } from 'react'
import {
  ImageBlockedError,
  ImageProcessingTimeoutError,
  uploadImageFile,
} from '@/lib/api/client/images'
import { toast } from 'sonner'
import { validateImageFile } from '@/lib/utils/image-types'
import {
  countRejected,
  showKnownUploadErrors,
  showOtherMultipleUploadErrors,
  showSingleUploadError,
} from './image-upload-toasts'

interface UseImageUploadButtonOptions {
  maxFiles?: number
  multiple: boolean
  onUploaded: (imageId: string, originalFile: File) => void | Promise<void>
  onUploadEnd?: () => void
  onUploadStart?: () => void
}

export function useImageUploadButton({
  maxFiles,
  multiple,
  onUploaded,
  onUploadEnd,
  onUploadStart,
}: UseImageUploadButtonOptions) {
  const t = useTranslations()
  const [uploading, setUploading] = useState(false)
  const [uploadingCount, setUploadingCount] = useState(0)
  const [processingCount, setProcessingCount] = useState(0)

  const uploads = useRef<AbortController | null>(null)
  useEffect(() => {
    const controller = new AbortController()
    uploads.current = controller
    return () => controller.abort()
  }, [])

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    if (!e.target.files || e.target.files.length === 0) return

    if (!multiple) {
      const file = e.target.files[0]!
      e.target.value = ''
      await handleSingleFile(file)
      return
    }

    await handleMultipleFiles(e.target.files)
    e.target.value = ''
  }

  async function handleMultipleFiles(fileList: FileList) {
    let files = [...fileList]
    const selectedCount = files.length

    if (maxFiles !== undefined && files.length > maxFiles) {
      toast.error(
        maxFiles === 1
          ? t('extracted.actions.onlyCountMoreImageCanBe_9868f5c5', { count: maxFiles })
          : t('extracted.actions.onlyCountMoreImagesCanBe_88717351', { count: maxFiles }),
      )
      files = files.slice(0, maxFiles)
    }

    const validFiles = validateSelectedFiles(files, selectedCount, t)
    if (validFiles.length === 0) return

    setUploading(true)
    setUploadingCount(validFiles.length)
    onUploadStart?.()

    try {
      const uploadResults = await uploadFiles(validFiles)
      if (uploads.current?.signal.aborted) return
      await showMultipleUploadResults(validFiles, uploadResults)
    } finally {
      resetUploadState()
    }
  }

  async function handleSingleFile(file: File) {
    const validationError = validateImageFile(file, t)
    if (validationError) {
      toast.error(validationError)
      return
    }

    setUploading(true)
    setUploadingCount(1)
    onUploadStart?.()
    try {
      const imageId = await uploadImageFile(file, {
        signal: uploads.current?.signal,
        onPhase: phase => {
          if (phase === 'processing') setProcessingCount(1)
        },
      })
      if (uploads.current?.signal.aborted) return
      await onUploaded(imageId, file)
    } catch (err) {
      if (!uploads.current?.signal.aborted) showSingleUploadError(err, t)
    } finally {
      resetUploadState()
    }
  }

  async function uploadFiles(validFiles: File[]) {
    return Promise.allSettled(
      validFiles.map(file =>
        uploadImageFile(file, {
          signal: uploads.current?.signal,
          onPhase: phase => {
            if (phase === 'processing') setProcessingCount(count => count + 1)
          },
        }),
      ),
    )
  }

  async function showMultipleUploadResults(
    validFiles: File[],
    uploadResults: PromiseSettledResult<string>[],
  ) {
    const known = {
      blockedCount: countRejected(uploadResults, ImageBlockedError),
      timeoutCount: countRejected(uploadResults, ImageProcessingTimeoutError),
      unavailableCount: countRejected(uploadResults, ImageUnavailableError),
    }
    const uploadFailures = uploadResults.filter(result => result.status === 'rejected').length
    const successfulUploads = uploadResults.flatMap((result, index) =>
      result.status === 'fulfilled' ? [{ id: result.value, file: validFiles[index]! }] : [],
    )
    const callbackFailures = await notifyUploadedImages(successfulUploads)
    const failCount = uploadFailures + callbackFailures

    showKnownUploadErrors(t, known)
    showOtherMultipleUploadErrors(
      t,
      validFiles.length,
      failCount,
      known.blockedCount + known.timeoutCount + known.unavailableCount,
    )
  }

  async function notifyUploadedImages(successfulUploads: { id: string; file: File }[]) {
    return successfulUploads.reduce(async (prev, { id, file }) => {
      const failures = await prev
      try {
        await onUploaded(id, file)
        return failures
      } catch {
        return failures + 1
      }
    }, Promise.resolve(0))
  }

  function resetUploadState() {
    setUploading(false)
    setUploadingCount(0)
    setProcessingCount(0)
    onUploadEnd?.()
  }

  return {
    handleFileSelect,
    processingCount,
    uploading,
    uploadingCount,
  }
}

function validateSelectedFiles(files: File[], selectedCount: number, t: Translator) {
  const validFiles: File[] = []
  for (const file of files) {
    const validationError = validateImageFile(file, t)
    if (validationError) {
      toast.error(selectedCount > 1 ? `${file.name}: ${validationError}` : validationError)
    } else {
      validFiles.push(file)
    }
  }
  return validFiles
}
