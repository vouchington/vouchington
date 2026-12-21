import type {
  ElectedRelationSubjectFamily,
  ElectedRelationTable,
} from '@data-stores/psql/config-driven/utils/election-schema-config'
import type { TransactionQuery } from '@data-stores/psql/types'
import { assertNever } from '@modules/utils/assert-never'
import { runSequentially } from '@modules/utils/run-sequentially'
import { getEntityRelationIntegrityTargetColumn } from '@services/entity-relations/metadata'
import { addUserDeletionRelationEffects } from '@services/user-deletions/external-work'
import type { EntityRelationVoteTarget } from './delete-entity-relation-votes.mts'
import { getElectedRelationMetadata } from './relation-impact-targets.mts'

const relationTables = [
  'relation__user__category__topic',
  'relation__post__category__topic',
  'relation__post__category__topic_alias',
  'relation__post__related__post',
  'relation__post__related__url',
  'relation__topic__related__topic',
  'relation__topic__category__topic',
  'relation__topic__publisher_type__topic',
  'relation__topic__faq__post',
  'relation__topic__related__post',
  'relation__topic__related__url',
  'relation__topic__faq__url',
  'relation__topic__guide__url',
  'relation__topic__landing_page__url',
  'relation__topic__terms_of_service__url',
  'relation__rss_feed_item__category__topic',
  'relation__rss_feed_item__category__topic_alias',
] as const satisfies readonly ElectedRelationTable[]
const impactTables = relationTables.map(table => ({
  table,
  retained: `retained_${table}`,
  column: `${table}_id`,
}))

async function ensureDeletedRelationSubjectRoots(
  query: TransactionQuery,
  family: ElectedRelationSubjectFamily,
  ids: readonly string[],
): Promise<void> {
  switch (family) {
    case 'user':
      await query(
        `/* ensureDeletedRelationSubjectRoots */
         INSERT INTO retained_user_identities (id)
         SELECT id FROM UNNEST($1::uuid[]) AS root(id)
         ORDER BY id ON CONFLICT (id) DO NOTHING`,
        [ids],
      )
      return
    case 'post':
      await query(
        `/* ensureDeletedRelationSubjectRoots */
         INSERT INTO retained_post_identities (id)
         SELECT id FROM UNNEST($1::uuid[]) AS root(id)
         ORDER BY id ON CONFLICT (id) DO NOTHING`,
        [ids],
      )
      return
    case 'topic':
      await query(
        `/* ensureDeletedRelationSubjectRoots */
         INSERT INTO retained_topic_identities (id)
         SELECT id FROM UNNEST($1::uuid[]) AS root(id)
         ORDER BY id ON CONFLICT (id) DO NOTHING`,
        [ids],
      )
      return
    case 'rss_feed_item':
      await query(
        `/* ensureDeletedRelationSubjectRoots */
         INSERT INTO retained_rss_feed_item_identities (id)
         SELECT id FROM UNNEST($1::uuid[]) AS root(id)
         ORDER BY id ON CONFLICT (id) DO NOTHING`,
        [ids],
      )
      return
    default:
      assertNever(family, 'Unknown elected relation subject family')
  }
}

/** The deleted vote tuple, not a pre-delete candidate, authorizes each retained relation identity. */
export async function recordDeletedRelationImpacts(
  query: TransactionQuery,
  requestId: string,
  deleted: readonly EntityRelationVoteTarget[],
): Promise<void> {
  const byTable = new Map<ElectedRelationTable, EntityRelationVoteTarget[]>()
  const rootsByFamily = new Map<ElectedRelationSubjectFamily, Set<string>>()
  for (const target of deleted) {
    const metadata = getElectedRelationMetadata(target.relationTable)
    const family = metadata.subject_type as ElectedRelationSubjectFamily
    const roots = rootsByFamily.get(family) ?? new Set<string>()
    roots.add(target.subjectId)
    rootsByFamily.set(family, roots)
    const table = metadata.table_name as ElectedRelationTable
    const targets = byTable.get(table) ?? []
    targets.push(target)
    byTable.set(table, targets)
  }
  await runSequentially(
    [...rootsByFamily]
      .toSorted(([left], [right]) => left.localeCompare(right))
      .map(
        ([family, ids]) =>
          () =>
            ensureDeletedRelationSubjectRoots(query, family, [...ids]),
      ),
  )
  for (const [relationTable, targets] of [...byTable].toSorted(([left], [right]) =>
    left.localeCompare(right),
  )) {
    // oxlint-disable-next-line no-await-in-loop -- sorted concrete relation owners preserve FK lock order.
    await recordRelationTableImpacts(query, requestId, relationTable, targets)
  }
}

async function recordRelationTableImpacts(
  query: TransactionQuery,
  requestId: string,
  relationTable: (typeof relationTables)[number],
  targets: readonly EntityRelationVoteTarget[],
): Promise<void> {
  const entry = impactTables.find(row => row.table === relationTable)
  if (!entry) throw new Error(`Unknown elected relation table: ${relationTable}`)
  const { retained } = entry
  const column = getEntityRelationIntegrityTargetColumn(getElectedRelationMetadata(relationTable))
  const unique = [
    ...new Map(
      targets.map(target => [`${target.subjectId}:${target.entityRelationId}`, target]),
    ).values(),
  ]
  const subjects = unique.map(target => target.subjectId)
  const relations = unique.map(target => target.entityRelationId)
  await query(
    `/* ensureDeletedRelationIdentities */
     INSERT INTO ${retained} (subject_id, id)
     SELECT subject_id, relation_id FROM UNNEST($1::uuid[], $2::uuid[]) AS target(subject_id, relation_id)
     ORDER BY subject_id, relation_id ON CONFLICT (subject_id, id) DO NOTHING`,
    [subjects, relations],
  )
  await query(
    `/* insertDeletedRelationImpacts */
     INSERT INTO user_deletion_relation_impacts (request_id, subject_id, ${column})
     SELECT $1::uuid, subject_id, relation_id
     FROM UNNEST($2::uuid[], $3::uuid[]) AS target(subject_id, relation_id)
     ORDER BY subject_id, relation_id ON CONFLICT DO NOTHING`,
    [requestId, subjects, relations],
  )
  const { rows: impacts } = await query<{ id: string }>(
    `/* findDeletedRelationImpacts */
     SELECT impact.id FROM user_deletion_relation_impacts impact
     JOIN UNNEST($2::uuid[], $3::uuid[]) AS target(subject_id, relation_id)
       ON impact.subject_id = target.subject_id AND impact.${entry.column} = target.relation_id
     WHERE impact.request_id = $1::uuid ORDER BY impact.id`,
    [requestId, subjects, relations],
  )
  await addUserDeletionRelationEffects(
    requestId,
    impacts.map(impact => impact.id),
    query,
  )
}
