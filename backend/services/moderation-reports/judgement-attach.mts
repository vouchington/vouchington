import type { QueryOptions } from '@data-stores/psql'
import type { ModerationReportEntityType } from './config.mts'
import { getLatestJudgementsForEntitiesBatch } from './judgements.mts'
import { getReportJudgementContextsForEntitiesBatch } from './judgement-context.mts'
import type { FullJudgementSummary } from './full-judgement-summary.mts'
export type { FullJudgementSummary } from './full-judgement-summary.mts'

/** Attach `judgement` to each report-like object that has entity_type and entity_id. */
export async function attachJudgements<
  T extends { entity_type: ModerationReportEntityType; entity_id: string },
>(
  items: T[],
  options?: QueryOptions,
): Promise<Array<T & { judgement: FullJudgementSummary | null }>> {
  if (items.length === 0) return []

  const seen = new Set<string>()
  const entities: Array<{ entityType: ModerationReportEntityType; entityId: string }> = []
  for (const item of items) {
    const key = `${item.entity_type}:${item.entity_id}`
    if (!seen.has(key)) {
      seen.add(key)
      entities.push({ entityType: item.entity_type, entityId: item.entity_id })
    }
  }

  const [judgementsMap, contextsMap] =
    options?.query || options?.client
      ? [
          await getLatestJudgementsForEntitiesBatch(entities, options),
          await getReportJudgementContextsForEntitiesBatch(entities, options),
        ]
      : await Promise.all([
          getLatestJudgementsForEntitiesBatch(entities, options),
          getReportJudgementContextsForEntitiesBatch(entities, options),
        ])
  return items.map(item => {
    const key = `${item.entity_type}:${item.entity_id}`
    const raw = judgementsMap.get(key)
    const context = contextsMap.get(key)
    const judgement: FullJudgementSummary | null = raw
      ? {
          id: raw.id,
          recommended_action: raw.recommended_action,
          public_response: raw.public_response,
          internal_response: raw.internal_response,
          is_stale: raw.context_hash !== context?.contextHash,
          judged_report_count: raw.context_report_count,
          judged_report_count_capped: raw.is_context_report_count_capped,
          current_report_count: context?.reportCount ?? 0,
          current_report_count_capped: context?.reportCountCapped ?? false,
        }
      : null
    return { ...item, judgement }
  })
}
