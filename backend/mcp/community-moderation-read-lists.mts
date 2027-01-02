import assert from 'http-assert'
import { getPaginationLimitsForContract } from '@services/pagination'
import { indexById } from '@modules/utils'
import {
  buildPageInfo,
  decodeUuidCursor,
  isRankingCursor,
  rankingPaginationParser,
} from '@modules/pagination'
import {
  getApplicationForm,
  getCommunityApplication,
  searchApplications,
  searchCommunityBans,
  listActiveCommunityBans,
  getCommunityBanDetail,
  searchCommunityRestrictions,
  searchInvites,
  loadCommunityForModerator,
} from '@services/communities'
import { getUserPublicByAnyCachedBatch } from '@services/entity-fetch'
import { getMyCommunityVacationSettings } from '@services/community-member-vacations'
import { getCommunitySavedReplies } from '@services/modmail'
import type {
  CommunityModerationArgs,
  CommunityModerationHandler,
} from './community-moderation-contract.mts'
import { communityWithGuard } from './community-moderation-guards.mts'

function page(args: CommunityModerationArgs) {
  return { limit: args.limit as number | undefined, after: args.after as string | undefined }
}

async function readBanPage(communityId: string, args: CommunityModerationArgs, active = false) {
  const result = await (active
    ? listActiveCommunityBans(communityId, args.userId as string, page(args))
    : searchCommunityBans(communityId, page(args)))
  const publicUsers = await getUserPublicByAnyCachedBatch(result.results.map(b => b.user_id))
  return {
    results: result.results.map(b => ({ __entity_type: 'community_ban', id: b.id })),
    page_info: result.page_info,
    community_bans: Object.fromEntries(result.results.map(ban => [ban.id, ban])),
    users: indexById(publicUsers.filter(user => user != null)),
  }
}

async function readApplicationPage(communityId: string, args: CommunityModerationArgs) {
  const result = await searchApplications(communityId, {
    ...page(args),
    status: args.status as 'pending' | 'approved' | 'rejected' | undefined,
  })
  const publicUsers = await getUserPublicByAnyCachedBatch(result.results.map(a => a.user_id))
  return {
    results: result.results.map(a => ({
      __entity_type: 'community_application_summary',
      id: a.id,
    })),
    page_info: result.page_info,
    community_application_summaries: indexById(result.results),
    users: indexById(publicUsers.filter(user => user != null)),
  }
}

export const communityModerationReadLists: Record<string, CommunityModerationHandler> = {
  async read_application_questions(user, args) {
    const { community } = await loadCommunityForModerator(user, args.community)
    return getApplicationForm(community.id)
  },

  async list_applications(user, args) {
    const { community } = await loadCommunityForModerator(user, args.community)
    return readApplicationPage(community.id, args)
  },

  async read_application(user, args) {
    const { community } = await loadCommunityForModerator(user, args.community)
    return { community_application: await getCommunityApplication(community.id, args.id as string) }
  },

  async list_bans(user, args) {
    const { community } = await communityWithGuard(user, args.community, 'bans')
    return readBanPage(community.id, args)
  },

  async list_active_bans(user, args) {
    const { community } = await communityWithGuard(user, args.community, 'bans')
    return readBanPage(community.id, args, true)
  },

  async read_ban(user, args) {
    const { community } = await communityWithGuard(user, args.community, 'bans')
    const ban = await getCommunityBanDetail(community.id, args.banId as string)
    assert(ban, 404, 'Ban not found')
    const { case_id: _, ...community_ban } = ban
    return { community_ban }
  },

  async list_invites(user, args) {
    const { community } = await loadCommunityForModerator(user, args.community)
    const result = await searchInvites(community.id, page(args))
    return {
      results: result.results.map(i => ({ __entity_type: 'community_invite', id: i.id })),
      page_info: result.page_info,
      community_invites: indexById(result.results),
    }
  },

  async list_restrictions(user, args) {
    const { community } = await communityWithGuard(user, args.community, 'moderate')
    const result = await searchCommunityRestrictions(community.id, {
      ...page(args),
      status: args.status as 'active' | 'past' | undefined,
    })
    return {
      results: result.results.map(r => ({ __entity_type: 'community_restriction', id: r.id })),
      page_info: result.page_info,
      community_restrictions: indexById(result.results),
    }
  },

  async list_saved_replies(user, args) {
    const { community } = await communityWithGuard(user, args.community, 'saved_replies')
    const { after: encodedAfter, limit } = rankingPaginationParser.parse(
      args,
      getPaginationLimitsForContract(rankingPaginationParser.queryContract),
    )
    const after = encodedAfter
      ? decodeUuidCursor(encodedAfter, isRankingCursor, 'Invalid saved reply cursor')
      : undefined
    const rows = await getCommunitySavedReplies(community.id, { after, limit })
    const hasMore = rows.length > limit
    const results = rows.slice(0, limit)
    return {
      results,
      page_info: buildPageInfo(results, {
        hasNextPage: hasMore,
        getCursor: reply => ({ ranking: reply.order_index, id: reply.id }),
      }),
    }
  },

  async read_moderator_vacation(user, args) {
    const { community } = await communityWithGuard(user, args.community, 'vacation')
    return getMyCommunityVacationSettings(user.id, { communityId: community.id })
  },
}
