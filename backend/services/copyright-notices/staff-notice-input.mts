import assert from 'http-assert'
import { isUUID } from '@modules/utils'
import { getCopyrightClaimantTargetsMax } from './config.mts'
import { parseNoticeFields } from './notice-fields.mts'
import { parseCopyrightTargets } from './http-input.mts'
export function parseStaffCopyrightNoticeForm(body: Record<string, unknown>) {
  const fields = parseNoticeFields(body)
  const targets = body.targets
  const max = getCopyrightClaimantTargetsMax()
  if (!Array.isArray(targets) || !targets.length || targets.length > max)
    return { ...fields, targets: parseCopyrightTargets(targets, max) }
  const seen = new Set<string>()
  const images = parseStaffImageTargets(
    targets.filter(item => item?.surface !== 'media-upload'),
    max,
  )
  let index = 0
  return {
    ...fields,
    targets: targets.map(item => {
      if (item?.surface !== 'media-upload') return images[index++]!
      const uploadId: unknown = item.media_upload_id
      assert(typeof uploadId === 'string' && isUUID(uploadId), 422, 'Invalid media upload')
      const mediaUploadId = uploadId.toLowerCase()
      assert(!seen.has(mediaUploadId), 422, 'targets must be unique')
      seen.add(mediaUploadId)
      return { surfaceKind: 'media-upload' as const, mediaUploadId }
    }),
  }
}

function parseStaffImageTargets(items: unknown[], max: number) {
  return items.length ? parseCopyrightTargets(items, max) : []
}
