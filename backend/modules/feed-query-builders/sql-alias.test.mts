import sql from 'sql-template-strings'
import { describe, expect, it } from 'vitest'
import { feedIsEnabledAndDiscoverableSql } from './discoverability-sql.mts'
import { buildHotScoreExpression } from './hot-score.mts'
import { buildNotificationPostRecipientEligibilityFilter } from './post-notification-eligibility.mts'
import { buildPostAccessEligibilityFilter } from './post-publication-access.mts'
import {
  buildDirectPostEligibilityFilter,
  buildNotificationPostEligibilityFilter,
  buildOtherwisePublicPostEligibilityFilter,
  buildPublicPostEligibilityFilter,
  buildViewerPostDiscoveryEligibilityFilter,
} from './post-publication-eligibility.mts'
import { storyMemberRankedAboveSql } from './story-member-ranked-above-sql.mts'
import { storyOfficialItemIdSql } from './story-official-item-sql.mts'

const unsafeAlias = 'invalid.alias'
const aliasError = new Error(`Unsafe SQL alias: ${unsafeAlias}`)
const userId = '00000000-0000-7000-8000-000000000001'
const reader = { currentUserId: userId, isModerationStaff: false }

describe('SQL alias errors', () => {
  it.each([
    { name: 'notification publication', buildFilter: buildNotificationPostEligibilityFilter },
    {
      name: 'otherwise-public publication',
      buildFilter: buildOtherwisePublicPostEligibilityFilter,
    },
    { name: 'public publication', buildFilter: buildPublicPostEligibilityFilter },
    {
      name: 'direct post eligibility',
      buildFilter: (candidate: string, root: string) =>
        buildDirectPostEligibilityFilter(candidate, root, reader),
    },
    {
      name: 'viewer post discovery',
      buildFilter: (candidate: string, root: string) =>
        buildViewerPostDiscoveryEligibilityFilter(candidate, root, {
          currentUserId: userId,
          isAdministrator: false,
        }),
    },
    {
      name: 'post access',
      buildFilter: (candidate: string, root: string) =>
        buildPostAccessEligibilityFilter(candidate, root, {
          ...reader,
          requireActiveCommunity: true,
        }),
    },
    {
      name: 'notification recipient eligibility',
      buildFilter: (candidate: string, root: string) =>
        buildNotificationPostRecipientEligibilityFilter(candidate, root, userId),
    },
  ])('$name rejects invalid candidate and root aliases', ({ buildFilter }) => {
    expect(() => buildFilter(unsafeAlias, 'root_post')).toThrow(aliasError)
    expect(() => buildFilter('candidate_post', unsafeAlias)).toThrow(aliasError)
  })

  it('rejects an invalid feed alias in the discoverability predicate', () => {
    expect(() => feedIsEnabledAndDiscoverableSql(unsafeAlias)).toThrow(aliasError)
  })

  it('rejects an invalid post alias in the hot-score expression', () => {
    expect(() => buildHotScoreExpression(unsafeAlias)).toThrow(aliasError)
  })

  it('rejects an invalid member alias in the story rank probe', () => {
    expect(() =>
      storyMemberRankedAboveSql({
        storyIdSql: sql`item.story_id`,
        itemScoreSql: sql`COALESCE(item.votes_score_sort, 0)`,
        itemIdSql: sql`item.id`,
        memberAlias: unsafeAlias,
        memberEligibility: sql`TRUE`,
      }),
    ).toThrow(aliasError)
  })

  it('rejects an invalid member alias in the official item lookup', () => {
    expect(() =>
      storyOfficialItemIdSql({
        storyIdSql: sql`item.story_id`,
        memberAlias: unsafeAlias,
        memberEligibility: sql`TRUE`,
      }),
    ).toThrow(aliasError)
  })
})
