import { describe, expect, it } from 'vitest'
import {
  createUserFollowRelationUpdateStatementForTest,
  createUserMuteRelationUpdateStatementForTest,
} from '@voucha/test-helpers'
import { getEntityRelationMetadataOrThrow } from './metadata.mts'
import {
  appendDeletedRelationReturning,
  getDeletedFollowPairs,
} from './deleted-relation-results.mts'
import { getUndoFollowActivityId } from '@queues/activitypub/enqueues/delivery'

const followRelation = getEntityRelationMetadataOrThrow({
  subjectType: 'user',
  predicate: 'follow',
  objectType: 'user',
})
const muteRelation = getEntityRelationMetadataOrThrow({
  subjectType: 'user',
  predicate: 'mute',
  objectType: 'user',
})

describe('deleted relation results', () => {
  it('returns ActivityPub identities only for user Follow deletions', () => {
    const followQuery = createUserFollowRelationUpdateStatementForTest()
    appendDeletedRelationReturning(followQuery, followRelation)

    expect(followQuery.text).toContain(
      'RETURNING subject_id, object_id, outbound_activitypub_follow_activity_id',
    )

    const muteQuery = createUserMuteRelationUpdateStatementForTest()
    appendDeletedRelationReturning(muteQuery, muteRelation)

    expect(muteQuery.text).toContain('RETURNING subject_id, object_id')
    expect(muteQuery.text).not.toContain('outbound_activitypub_follow_activity_id')
    expect(muteQuery.text).not.toContain('undo_activity_id')
    expect(getDeletedFollowPairs([{ subject_id: 'muter', object_id: 'muted' }])).toEqual([])
  })

  it('derives the Undo id from the deleted Follow activity id', () => {
    expect(
      getDeletedFollowPairs([
        {
          subject_id: 'follower',
          object_id: 'followee',
          outbound_activitypub_follow_activity_id: 'follow-activity',
        },
      ]),
    ).toEqual([
      {
        subjectId: 'follower',
        objectId: 'followee',
        activityPubUndoIdentity: {
          originalActivityId: 'follow-activity',
          undoActivityId: getUndoFollowActivityId('follow-activity'),
        },
      },
    ])
  })
})
