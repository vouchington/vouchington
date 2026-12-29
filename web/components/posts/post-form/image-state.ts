import { hasErrorCode } from '@vouchington/api-client'
import { toast } from 'sonner'
import { getPostImageUpdateFailureMessage } from '@/lib/api/image-placement-limit'
import type { Translator } from '@ts-shared/ui-messages'
import { useRef, useState } from 'react'
import { setPostImages } from '@/lib/api/client/post-mutations'
import type { Post } from '@/types/posts'
import type { ImageEntry } from '../post-form-images-fieldset'

export function usePostImageState(post?: Post) {
  const originalImages = useRef(post?.images ?? [])
  const [images, setImages] = useState<ImageEntry[]>(
    () => post?.images?.map(img => ({ ...img, key: crypto.randomUUID() })) ?? [],
  )
  const [isUploading, setIsUploading] = useState(false)

  const handleImageUploaded = (imageId: string, originalFile: File) => {
    setImages(prev => [
      ...prev,
      {
        key: crypto.randomUUID(),
        image_id: imageId,
        originalFile,
        order_index: prev.length,
        caption: '',
      },
    ])
  }

  const removeImage = (index: number) => {
    setImages(prev => {
      const remaining: typeof prev = []
      for (const [i, image] of prev.entries()) {
        if (i !== index) remaining.push({ ...image, order_index: remaining.length })
      }
      return remaining
    })
  }

  const moveImage = (index: number, direction: -1 | 1) => {
    setImages(prev => {
      const next = [...prev]
      const target = index + direction
      if (target < 0 || target >= next.length) return prev
      const a = next[target]!
      const b = next[index]!
      next[index] = a
      next[target] = b
      return next.map((img, i) => ({ ...img, order_index: i }))
    })
  }

  const updateCaption = (index: number, caption: string) => {
    setImages(prev => prev.map((img, i) => (i === index ? { ...img, caption } : img)))
  }

  return {
    getSubmissionImages: () => ({ images, originalImages: originalImages.current }),
    handleImageUploaded,
    images,
    isUploading,
    moveImage,
    removeImage,
    setIsUploading,
    updateCaption,
  }
}

export async function syncImages(
  saved: Post,
  originalImages: NonNullable<Post['images']>,
  uploadedImages: Parameters<typeof setPostImages>[1],
  t: Translator,
): Promise<void> {
  const originalById = new Map(originalImages.map(img => [img.image_id, img]))
  const imagesChanged =
    uploadedImages.length !== originalImages.length ||
    uploadedImages.some(img => {
      const orig = originalById.get(img.image_id)
      return !orig || img.order_index !== orig.order_index || img.caption !== orig.caption
    })
  if (!imagesChanged) return
  try {
    await setPostImages(
      saved.id,
      uploadedImages,
      originalImages.map(({ image_id, order_index, caption }) => ({
        image_id,
        order_index,
        caption: caption ?? '',
      })),
    )
  } catch (err) {
    if (hasErrorCode(err, 'POST_IMAGES_CHANGED')) throw err
    toast.error(getPostImageUpdateFailureMessage(err, t, t('shared.postImageUpdateLimit')))
  }
}
