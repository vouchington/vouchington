import { describe, expect, it } from 'vitest'
import { getEntityRelationMetadataOrThrow } from './metadata.mts'
import { getDeletedFollowPairs } from './deleted-relation-results.mts'

const deleted = [{ subject_id: 'subject', object_id: 'object' }]

describe('deleted relation results', () => {
  it('returns pairs only for user Follow deletions', () => {
    const relation = (predicate: 'follow' | 'mute') =>
      getEntityRelationMetadataOrThrow({ subjectType: 'user', predicate, objectType: 'user' })

    expect(getDeletedFollowPairs(relation('follow'), deleted)).toEqual([
      { subjectId: 'subject', objectId: 'object' },
    ])
    expect(getDeletedFollowPairs(relation('mute'), deleted)).toEqual([])
  })
})
