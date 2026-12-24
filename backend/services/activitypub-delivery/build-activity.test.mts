import { describe, expect, it } from 'vitest'
import { getActivityUri, getActorUri, getPostUri } from '@modules/activitypub-uris'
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

  const PUBLIC = 'https://www.w3.org/ns/activitystreams#Public'
  const note = {
    postId: 'post-1',
    url: 'https://voucha.ai/discussion/post',
    title: 'Title',
    excerpt: 'Excerpt',
    publishedAt: new Date('2026-12-01T00:00:00Z'),
    revisedAt: null,
  }

  it('publishes a post as a public Note addressed to followers', () => {
    const activity = buildActivityJson({
      activityId: 'activity-1',
      activityType: 'Create',
      sourceUserId: 'user-2',
      note,
    })
    expect(activity).toMatchObject({
      type: 'Create',
      to: [PUBLIC],
      cc: [`${getActorUri('user-2')}/followers`],
      object: {
        id: getPostUri('post-1'),
        type: 'Note',
        attributedTo: getActorUri('user-2'),
        url: note.url,
        published: '2026-12-01T00:00:00.000Z',
      },
    })
    expect(activity.object).not.toHaveProperty('updated')
  })

  it('dates an edit, because servers ignore an Update without it', () => {
    expect(
      buildActivityJson({
        activityId: 'activity-2',
        activityType: 'Update',
        sourceUserId: 'user-2',
        note: { ...note, revisedAt: new Date('2026-12-02T00:00:00Z') },
      }),
    ).toMatchObject({ type: 'Update', object: { updated: '2026-12-02T00:00:00.000Z' } })
  })

  it('deletes a post by its id, and an account by the actor', () => {
    const base = { activityId: 'activity-3', sourceUserId: 'user-2' }
    expect(buildActivityJson({ ...base, activityType: 'Delete', postId: 'post-1' })).toMatchObject({
      type: 'Delete',
      object: { id: getPostUri('post-1'), type: 'Tombstone' },
    })
    expect(buildActivityJson({ ...base, activityType: 'Leave' })).toMatchObject({
      type: 'Delete',
      object: getActorUri('user-2'),
    })
  })
})
