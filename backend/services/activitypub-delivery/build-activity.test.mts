import { describe, expect, it } from 'vitest'
import { getActivityUri, getActorUri } from '@modules/activitypub-uris'
import { buildActivityJson } from './build-activity.mts'
import type { BuildActivityInput } from './types.mts'

describe('buildActivityJson', () => {
  it('builds an Accept activity embedding the original Follow', () => {
    const input: BuildActivityInput = {
      activityId: 'activity-6',
      activityType: 'Accept',
      sourceUserId: 'user-2',
      followActivityId: 'https://remote.example/activities/follow-1',
      followActorUri: 'https://remote.example/users/alice',
    }

    expect(buildActivityJson(input)).toEqual({
      '@context': ['https://www.w3.org/ns/activitystreams', 'https://w3id.org/security/v1'],
      id: getActivityUri('activity-6'),
      type: 'Accept',
      actor: getActorUri('user-2'),
      object: {
        id: 'https://remote.example/activities/follow-1',
        type: 'Follow',
        actor: 'https://remote.example/users/alice',
        object: getActorUri('user-2'),
      },
    })
  })
})
