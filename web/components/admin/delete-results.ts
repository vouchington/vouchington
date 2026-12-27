import type { useTranslations } from '@/lib/i18n/use-translations'
import type { DeletePostResponseBody } from '@/types/api-responses'

/** Count distinct targets, even when several reports refer to the same post. */
export function formatDeleteResults(
  t: ReturnType<typeof useTranslations>,
  results: PromiseSettledResult<DeletePostResponseBody>[],
) {
  let deleted = 0
  let removed = 0
  for (const result of results) {
    if (result.status === 'rejected') continue
    if (result.value.outcome === 'deleted') deleted++
    else removed++
  }
  if (!deleted && !removed) return ''
  const counts = t('shared.postDeletion.summary', { deleted, removed })
  return removed ? `${counts} ${t('shared.postDeletion.appeal')}` : counts
}
