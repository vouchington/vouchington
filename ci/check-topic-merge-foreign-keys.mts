import type { PostgresCompleteCatalog } from 'no-mistakes'

import { derivedReferences } from '../backend/services/topics/merge-derived-references.mts'
import {
  TOPIC_MERGE_REFERENCE_GROUPS,
  TOPIC_MERGE_SUBTYPE_TABLES,
} from '../backend/services/topics/merge-reference-inventory.mts'
import {
  collisionReferences,
  plainReferences,
} from '../backend/services/topics/merge-references.mts'
import { relationReferences } from '../backend/services/topics/merge-relations.mts'
import { subtypeReferences } from '../backend/services/topics/merge-subtypes.mts'

export function topicMergeForeignKeyFailures(schemaSnapshot: PostgresCompleteCatalog): string[] {
  const topicFailures: string[] = []
  const targets = new Set<string>(['topics'])
  const subtypeKeys: [string, string][] = []
  for (const table of TOPIC_MERGE_SUBTYPE_TABLES) {
    targets.add(table)
    subtypeKeys.push([`${table}.topic_id`, 'subtype'])
  }
  const foreignKeys = Object.entries(schemaSnapshot.tables).flatMap(([table, definition]) =>
    Object.values(definition.foreignKeys).flatMap(foreignKey => {
      if (!targets.has(foreignKey.referencedTable)) return []
      // A composite FK may carry program status alongside the topic ID.
      const target = foreignKey.referencedTable === 'topics' ? 'id' : 'topic_id'
      const index = foreignKey.referencedColumns.indexOf(target)
      return index < 0 ? [] : [`${table}.${foreignKey.columns[index]}`]
    }),
  )
  const grouped = Object.keys(TOPIC_MERGE_REFERENCE_GROUPS).toSorted()
  const actual = foreignKeys.toSorted()
  if (!sameList(grouped, actual)) {
    topicFailures.push(
      [
        'topic merge groups do not match topic foreign keys',
        `only in groups: ${absentFrom(grouped, actual).join(', ') || '(none)'}`,
        `only in schema: ${absentFrom(actual, grouped).join(', ') || '(none)'}`,
      ].join('\n'),
    )
  }

  const executedEntries: readonly (readonly [string, string])[] = [
    ...plainReferences.flatMap(({ table, columns }) =>
      columns.map(column => [`${table}.${column}`, 'references'] as const),
    ),
    ...collisionReferences.flatMap(({ table, columns }) =>
      columns.map(column => [`${table}.${column}`, 'collisions'] as const),
    ),
    ...Object.entries(relationReferences).flatMap(([table, columns]) =>
      columns.map(column => [`${table}.${column}`, 'collisions'] as const),
    ),
    ...subtypeReferences.flatMap(({ table, columns }) =>
      columns.map(column => [`${table}.${column}`, 'subtype'] as const),
    ),
    ...subtypeKeys,
    ['rewards_program_status_topics.lifetime_version_id', 'subtype'],
    ...derivedReferences.map(([table, column]) => [`${table}.${column}`, 'derived'] as const),
    ['classifier_candidates.topic_id', 'configuration'],
  ]
  const executed = new Map(executedEntries)
  if (executed.size !== executedEntries.length) {
    topicFailures.push('topic merge execution registry contains duplicate references')
  }
  const activeGroups: string[] = []
  for (const [reference, group] of Object.entries(TOPIC_MERGE_REFERENCE_GROUPS)) {
    if (group === 'history' || group === 'alias') continue
    activeGroups.push(reference)
    if (executed.get(reference) !== group) {
      topicFailures.push(
        `${reference}: group ${group} is not executed as ${executed.get(reference)}`,
      )
    }
  }
  const executedKeys = [...executed.keys()].toSorted()
  activeGroups.sort()
  if (!sameList(executedKeys, activeGroups)) {
    topicFailures.push(
      [
        'executed topic merge paths do not match active groups',
        `only executed: ${absentFrom(executedKeys, activeGroups).join(', ') || '(none)'}`,
        `only grouped: ${absentFrom(activeGroups, executedKeys).join(', ') || '(none)'}`,
      ].join('\n'),
    )
  }
  return topicFailures
}

function sameList(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((item, index) => item === right[index])
}

function absentFrom(items: readonly string[], other: readonly string[]): string[] {
  const seen = new Set(other)
  return [...new Set(items.filter(item => !seen.has(item)))]
}
