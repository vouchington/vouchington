import { describe, expect, it } from 'vitest'
import {
  getElectionVoteChoiceScore,
  getElectionVoteRateLimitKeys,
  isElectionVoteChoice,
  toElectionVoteChoice,
} from './vote-route-utils.mts'

describe('getElectionVoteRateLimitKeys', () => {
  it('counts an IPv6 address as its /64 network', () => {
    expect(getElectionVoteRateLimitKeys('user', '2001:db8:1:2::1', null)).toEqual([
      'uid:user',
      'ip:2001:db8:1:2::/64',
    ])
  })
})

describe('semantic election vote policies', () => {
  it('maps every sentiment choice to its weighted score', () => {
    expect([
      getElectionVoteChoiceScore('sentiment', 'vouch'),
      getElectionVoteChoiceScore('sentiment', 'like'),
      getElectionVoteChoiceScore('sentiment', 'neutral'),
      getElectionVoteChoiceScore('sentiment', 'dislike'),
      getElectionVoteChoiceScore('sentiment', 'disavow'),
    ]).toEqual([2, 1, 0, -1, -2])
  })

  it('keeps binary policies distinct from sentiment choices', () => {
    expect(isElectionVoteChoice('recommendation', 'support')).toBe(true)
    expect(isElectionVoteChoice('recommendation', 'like')).toBe(false)
    expect(isElectionVoteChoice('relation', 'confirm')).toBe(true)
    expect(isElectionVoteChoice('moderation', 'inaccurate')).toBe(true)
  })

  it('maps clear events and scores to choices', () => {
    expect(toElectionVoteChoice('sentiment', null)).toBeNull()
    expect(toElectionVoteChoice('sentiment', 2)).toBe('vouch')
    expect(toElectionVoteChoice('sentiment', 1)).toBe('like')
    expect(toElectionVoteChoice('sentiment', 0)).toBe('neutral')
    expect(toElectionVoteChoice('sentiment', -1)).toBe('dislike')
    expect(toElectionVoteChoice('sentiment', -2)).toBe('disavow')
    expect(toElectionVoteChoice('recommendation', -1)).toBe('oppose')
  })
})
