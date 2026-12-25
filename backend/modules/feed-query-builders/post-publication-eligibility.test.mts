import { describe, expect, it } from 'vitest'
import {
  buildDirectPostEligibilityFilter,
  buildNotificationPostEligibilityFilter,
  buildOtherwisePublicPostEligibilityFilter,
  buildPublicPostEligibilityFilter,
  buildViewerPostDiscoveryEligibilityFilter,
} from './post-publication-eligibility.mts'

describe('buildNotificationPostEligibilityFilter', () => {
  it('keeps canonical publication state independent of recipient access', () => {
    const statement = buildNotificationPostEligibilityFilter('candidate_post', 'access_post')

    expect(statement.text).toContain('candidate_post.deleted_at IS NULL')
    expect(statement.text).toContain('access_post.approved_at IS NOT NULL')
    expect(statement.text).toContain('candidate_post.archived_at IS NULL')
    expect(statement.text).toContain('publication_community.archived_at IS NULL')
    expect(statement.text).toContain('story_posts story_link')
    expect(statement.text).not.toContain("access_post.privacy = 'public'")
    expect(statement.text).not.toContain('FROM community_members member')
  })
})

describe('buildDirectPostEligibilityFilter', () => {
  it('keeps aliases in SQL while binding only viewer values', () => {
    const statement = buildDirectPostEligibilityFilter('candidate_post', 'access_post', {
      currentUserId: '00000000-0000-0000-0000-000000000001',
      isModerationStaff: false,
    })

    expect(statement.text).toContain('candidate_post.approved_at')
    expect(statement.text).toContain('access_post.approved_at')
    expect(statement.text).toContain('story_posts story_link')
    expect(statement.text).not.toContain('publication_community.archived_at')
    expect(statement.values).not.toContain('candidate_post')
    expect(statement.values).not.toContain('access_post')
  })

  it('leaves staff route-type handling to the caller while excluding deleted rows', () => {
    const statement = buildDirectPostEligibilityFilter('candidate_post', 'access_post', {
      currentUserId: null,
      isModerationStaff: true,
    })

    expect(statement.text).toContain('candidate_post.deleted_at IS NULL')
    expect(statement.text).toContain('access_post.deleted_at IS NULL')
    expect(statement.text).toContain('publication_candidate_author.deleted_at IS NULL')
    expect(statement.text).toContain('publication_root_author.deleted_at IS NULL')
    expect(statement.text).not.toContain('approved_at')
    expect(statement.text).not.toContain('story_posts')
  })

  it('rejects aliases that could inject SQL', () => {
    expect(() =>
      buildDirectPostEligibilityFilter('candidate_post; DROP TABLE posts', 'access_post', {
        currentUserId: null,
        isModerationStaff: false,
      }),
    ).toThrow('Unsafe SQL alias')
  })
})

describe('buildPublicPostEligibilityFilter', () => {
  it('enforces candidate and root publication state for anonymous discovery', () => {
    const statement = buildPublicPostEligibilityFilter('candidate_post', 'access_post')

    expect(statement.text).toContain('candidate_post.deleted_at IS NULL')
    expect(statement.text).toContain('access_post.deleted_at IS NULL')
    expect(statement.text).toContain('publication_candidate_author.deleted_at IS NULL')
    expect(statement.text).toContain('publication_root_author.deleted_at IS NULL')
    expect(statement.text).toContain('candidate_post.approved_at IS NOT NULL')
    expect(statement.text).toContain('access_post.approved_at IS NOT NULL')
    expect(statement.text).toContain('candidate_post.archived_at IS NULL')
    expect(statement.text).toContain('access_post.archived_at IS NULL')
    expect(statement.text).toContain("access_post.privacy = 'public'")
    expect(statement.text).toContain("access_post.broadcast = 'everyone'")
    expect(statement.text).toContain('publication_suspension.lifted_at IS NULL')
    expect(statement.text).toContain('publication_root_suspension.lifted_at IS NULL')
    expect(statement.text).toContain('publication_community.archived_at IS NULL')
    expect(statement.text).toContain('story_posts story_link')
  })

  it('allows registered-audience posts only when explicitly requested', () => {
    const statement = buildPublicPostEligibilityFilter('candidate_post', 'access_post', {
      includeRegisteredAudience: true,
    })

    expect(statement.text).toContain("access_post.broadcast IN ('everyone', 'users')")
    expect(statement.text).not.toContain("access_post.broadcast = 'everyone'")
  })
})

describe('buildOtherwisePublicPostEligibilityFilter', () => {
  it('keeps every anonymous publication gate except archive state', () => {
    const statement = buildOtherwisePublicPostEligibilityFilter('candidate_post', 'access_post')

    expect(statement.text).toContain('candidate_post.deleted_at IS NULL')
    expect(statement.text).toContain('candidate_post.approved_at IS NOT NULL')
    expect(statement.text).toContain('publication_suspension.lifted_at IS NULL')
    expect(statement.text).toContain("access_post.privacy = 'public'")
    expect(statement.text).toContain("access_post.broadcast = 'everyone'")
    expect(statement.text).toContain('publication_community.archived_at IS NULL')
    expect(statement.text).toContain('story_posts story_link')
    expect(statement.text).not.toContain('candidate_post.archived_at IS NULL')
    expect(statement.text).not.toContain('access_post.archived_at IS NULL')
  })
})

describe('buildViewerPostDiscoveryEligibilityFilter', () => {
  it('composes viewer exceptions with discovery-only archive and suspension gates', () => {
    const statement = buildViewerPostDiscoveryEligibilityFilter('candidate_post', 'access_post', {
      currentUserId: '00000000-0000-0000-0000-000000000001',
      isAdministrator: false,
    })

    expect(statement.text).toContain('candidate_post.approved_at IS NOT NULL')
    expect(statement.text).toContain('candidate_post.archived_at IS NULL')
    expect(statement.text).toContain('access_post.archived_at IS NULL')
    expect(statement.text).toContain('publication_suspension.lifted_at IS NULL')
    expect(statement.text).toContain("access_post.broadcast = 'everyone'")
    expect(statement.text).toContain('publication_discovery_follow.subject_id')
  })

  it('retains administrator clearance exceptions while enforcing discovery state', () => {
    const statement = buildViewerPostDiscoveryEligibilityFilter('candidate_post', 'access_post', {
      currentUserId: '00000000-0000-0000-0000-000000000001',
      isAdministrator: true,
    })

    expect(statement.text).not.toContain('approved_at')
    expect(statement.text).not.toContain('publication_discovery_follow')
    expect(statement.text).toContain('candidate_post.archived_at IS NULL')
    expect(statement.text).toContain('publication_suspension.lifted_at IS NULL')
  })

  it('allows community-owned discovery readers to include archived community content', () => {
    const statement = buildViewerPostDiscoveryEligibilityFilter('candidate_post', 'access_post', {
      currentUserId: '00000000-0000-0000-0000-000000000001',
      includeArchivedCommunities: true,
      isAdministrator: false,
    })

    expect(statement.text).not.toContain('publication_community.archived_at')
    expect(statement.text).toContain('candidate_post.archived_at IS NULL')
  })
})

describe('buildOtherwisePublicPostEligibilityFilter awaiting approval', () => {
  it('drops only the approvals and keeps every other condition', () => {
    const conditions = (includeAwaitingApproval: boolean) =>
      buildOtherwisePublicPostEligibilityFilter('candidate_post', 'access_post', {
        includeAwaitingApproval,
      }).text

    expect(conditions(true)).not.toContain('approved_at')
    expect(conditions(true)).toContain('access_post.rejected_at IS NULL')
    expect(
      conditions(true)
        .replace(
          'candidate_post.rejected_at IS NULL AND access_post.rejected_at IS NULL',
          'candidate_post.approved_at IS NOT NULL AND access_post.approved_at IS NOT NULL',
        )
        .replace('AND ((TRUE', 'AND ((publication_review.approved_at IS NOT NULL'),
    ).toBe(conditions(false))
  })
})
