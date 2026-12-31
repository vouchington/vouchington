import { entityRelationMetadatum } from '@services/entity-relations/metadata'
import { describe, expect, it } from 'vitest'
import { USER_BOOKMARK_TABLES } from './user-bookmark-tables.mts'

describe('bookmark bloom backfill', () => {
  it('covers user bookmark relations other than read history', () => {
    const expected = entityRelationMetadatum
      .filter(
        relation =>
          relation.subject_type === 'user' && relation.is_bookmark && relation.predicate !== 'read',
      )
      .map(relation => relation.table_name)
    expect(USER_BOOKMARK_TABLES.map(entry => entry.table).toSorted()).toEqual(expected.toSorted())
  })
})
