import { describe, expect, it } from 'vitest'
import { mapCurrentVotes } from './vote-get.mts'

describe('mapCurrentVotes', () => {
  it('projects only the public ElectionVote fields', () => {
    const createdAt = new Date('2026-08-10T00:00:00.000Z')

    const votes = mapCurrentVotes(
      {
        entityTable: 'topics',
        voteTable: 'topic_votes',
        entityIdColumn: 'topic_id',
        entityType: 'topic',
        deletedAtFilter: true,
        votePolicy: 'sentiment',
      },
      [
        {
          entity_id: 'topic-id',
          user_id: 'user-id',
          score: 2,
          created_at: createdAt,
          ip_address: '127.0.0.1',
          session_id: 'internal-session',
          vote_policy_entity_field: 'topic',
        },
      ],
    )

    expect(votes).toEqual([
      {
        __entity_type: 'election_vote',
        entity_id: 'topic-id',
        user_id: 'user-id',
        choice: 'vouch',
        created_at: createdAt,
      },
    ])
  })

  it('excludes Clear rows from current vote projections', () => {
    expect(
      mapCurrentVotes(
        {
          entityTable: 'topics',
          voteTable: 'topic_votes',
          entityIdColumn: 'topic_id',
          entityType: 'topic',
          deletedAtFilter: true,
          votePolicy: 'sentiment',
        },
        [{ entity_id: 'topic-id', user_id: 'user-id', score: null, created_at: new Date() }],
      ),
    ).toEqual([])
  })
})
