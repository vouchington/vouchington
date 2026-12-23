'use client'

import { useRef } from 'react'
import type { Translator } from '@ts-shared/ui-messages'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { SUPPORTED_IMAGE_ACCEPT } from '@/lib/utils/image-types'
import { useTranslations } from '@/lib/i18n/use-translations'
import { useImageUploadButton } from './use-image-upload-button'

interface ImageUploadButtonProps {
  onUploaded: (imageId: string, originalFile: File) => void | Promise<void>
  onUploadStart?: () => void
  onUploadEnd?: () => void
  disabled?: boolean
  label?: string
  'data-pw'?: string
  multiple?: boolean
  maxFiles?: number
  /** Marks the button for `useRowFocus` as the place for the focus when no row is left. */
  'data-focus-fallback'?: boolean
}

export function ImageUploadButton({
  onUploaded,
  onUploadStart,
  onUploadEnd,
  disabled,
  label,
  'data-pw': dataPw = 'image-upload-button',
  multiple = false,
  maxFiles,
  'data-focus-fallback': isFocusFallback,
}: ImageUploadButtonProps) {
  const t = useTranslations()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const { handleFileSelect, processingCount, uploading, uploadingCount } = useImageUploadButton({
    maxFiles,
    multiple,
    onUploaded,
    onUploadEnd,
    onUploadStart,
  })
  const uploadingLabel = getUploadingLabel(t, processingCount > 0, uploadingCount)

  return (
    <>
      <Button
        type='button'
        variant='outline'
        size='sm'
        onClick={() => fileInputRef.current?.click()}
        loading={uploading}
        disabled={disabled || uploading}
        data-focus-fallback={isFocusFallback}
        {...(dataPw && { 'data-pw': `${dataPw}-trigger` })}
      >
        {uploading ? uploadingLabel : (label ?? t('shared.imageUpload.upload'))}
      </Button>
      <Input
        ref={fileInputRef}
        type='file'
        accept={SUPPORTED_IMAGE_ACCEPT}
        className='hidden'
        onChange={handleFileSelect}
        data-pw={dataPw}
        multiple={multiple}
      />
    </>
  )
}

function getUploadingLabel(t: Translator, inProcessingPhase: boolean, count: number) {
  if (inProcessingPhase) {
    return count > 1
      ? t('shared.imageUpload.processingMany', { count })
      : t('shared.imageUpload.processing')
  }

  return count > 1
    ? t('shared.imageUpload.uploadingMany', { count })
    : t('shared.imageUpload.uploading')
}
