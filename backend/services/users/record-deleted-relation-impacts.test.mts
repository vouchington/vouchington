import type { TransactionQuery } from '@data-stores/psql'
import { describe, expect, it, vi } from 'vitest'
import { recordDeletedRelationImpacts } from './record-deleted-relation-impacts.mts'

describe('recordDeletedRelationImpacts', () => {
  it('locks distinct deleted subject roots in family order before writing relation impacts', async () => {
    const query = vi
      .fn<(text: string, values: readonly unknown[]) => Promise<{ rows: never[] }>>()
      .mockResolvedValue({ rows: [] })
    const targets = ['user', 'topic', 'rss_feed_item', 'post'].map(subjectId => ({
      relationTable: `relation__${subjectId}__category__topic`,
      subjectId,
      entityRelationId: 'relation',
    }))
    await recordDeletedRelationImpacts(query as unknown as TransactionQuery, 'request', [
      ...targets,
      targets[0]!,
    ])

    expect(query).toHaveBeenCalledTimes(16)
    expect(query.mock.calls.slice(0, 4)).toEqual(
      ['post', 'rss_feed_item', 'topic', 'user'].map(family => [
        `/* ensureDeletedRelationSubjectRoots */
         INSERT INTO retained_${family}_identities (id)
         SELECT id FROM UNNEST($1::uuid[]) AS root(id)
         ORDER BY id ON CONFLICT (id) DO NOTHING`,
        [[family]],
      ]),
    )
  })
})
