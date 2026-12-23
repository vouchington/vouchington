import type { Translator } from '@ts-shared/ui-messages'
import type { TopicImportResult } from '@/lib/api/client/import-export'

/** Repeated names point at one topic, so topics are counted, not lines. */
export function summarizeTopicImport(t: Translator, results: TopicImportResult[]) {
  const followed = new Set<string>()
  const already = new Set<string>()
  const suggested = new Set<string>()
  const unfinished = new Map<string, string>()
  const skipped = new Set<string>()
  // Topics match without regard to capitals, so a repeat of a handled name is not a failure.
  const handled = new Set<string>()
  for (const result of results) {
    const name = result.input.trim().toLowerCase()
    if (result.status !== 'error' && result.status !== 'skipped') handled.add(name)
    if (result.status === 'followed') followed.add(result.entity_id ?? result.input)
    else if (result.status === 'already_following') already.add(result.entity_id ?? result.input)
    else if (result.status === 'recommendation_created')
      suggested.add(result.recommendation_post_id ?? result.input)
    else {
      if (!unfinished.has(name)) unfinished.set(name, result.input)
      if (result.status === 'skipped') skipped.add(name)
    }
  }
  for (const id of followed) already.delete(id)
  for (const name of handled) {
    unfinished.delete(name)
    skipped.delete(name)
  }
  const parts = [
    followed.size > 0 && t('shared.importResult.newlyFollowed', { count: followed.size }),
    already.size > 0 && t('shared.importResult.alreadyFollowed', { count: already.size }),
    suggested.size > 0 && t('shared.importResult.suggested', { count: suggested.size }),
    unfinished.size > 0 && t('shared.importResult.notImported', { count: unfinished.size }),
    skipped.size > 0 && t('shared.relationLimit.importSkipped', { count: skipped.size }),
  ]
  return { message: parts.filter(Boolean).join(' '), unfinished: [...unfinished.values()] }
}
