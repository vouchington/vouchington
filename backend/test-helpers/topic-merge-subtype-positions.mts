import { TOPIC_MERGE_SUBTYPE_TABLES } from '../services/topics/merge-reference-inventory.mts'

type SubtypeTable = (typeof TOPIC_MERGE_SUBTYPE_TABLES)[number]

/** Test every persisted position, even if the same name appears twice. */
export function topicMergeSubtypeCases() {
  const cases: { table: SubtypeTable; position: number }[] = []
  for (const table of TOPIC_MERGE_SUBTYPE_TABLES) cases.push({ table, position: cases.length })
  return cases
}

export function topicMergeSubtypePosition(table: SubtypeTable): number {
  const step = topicMergeSubtypeCases().find(entry => entry.table === table)
  if (!step) throw new Error(`Unknown topic merge subtype: ${table}`)
  return step.position
}
