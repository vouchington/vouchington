import { write } from '@data-stores/psql'
import { isFeatureFlagEnabled } from '@services/feature-flags'
import { SITEMAP_CONFIG } from '@voucha/config/sitemaps'
import assert from 'http-assert'
import type { CopyrightNoticeTargetInput } from './types.mts'

export async function resolvePrivateUploadTargets(ids: string[]) {
  const targets = new Map<string, CopyrightNoticeTargetInput>()
  if (!ids.length) return targets
  assert(await isFeatureFlagEnabled('privateMediaUploads'), 404, 'Not found')
  const { rows } = await write<{ id: string; revision: number }>(
    `/* resolvePrivateUploadTargets */
    SELECT placement.id, placement.revision FROM media_placements placement
    JOIN media_uploads upload ON upload.id = placement.id
    WHERE placement.id = ANY($1::uuid[]) AND placement.retired_at IS NULL AND upload.status='complete'`,
    [ids],
  )
  assert(rows.length === ids.length, 422, 'Private upload not found')
  for (const { id, revision } of rows)
    targets.set(id, {
      bindingFamily: 'upload',
      mediaUploadId: id,
      placementId: id,
      placementRevision: revision,
      hostedUseUrl: new URL(`/api/v1/media/${id}`, SITEMAP_CONFIG.BASE_URL).href,
    })
  return targets
}
