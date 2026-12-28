import type { Translator } from '@ts-shared/ui-messages'
import type { CommunityBanSummary, CommunityBansResponseBody } from '@/types/api-responses'

export function isBanActive(ban: CommunityBanSummary): boolean {
  return !ban.lifted_at && (!ban.expires_at || new Date(ban.expires_at) > new Date())
}

export function banEndLabel(ban: CommunityBanSummary, t: Translator): string {
  if (!ban.expires_at) return t('extracted.communities.communityBanDialog.permanent_455a9549')
  return t('extracted.memberships.membershipStatus.expiresDate_5c6d7e8f', {
    date: ban.expires_at.split('T')[0]!,
  })
}

export function displayedBans(
  pages: CommunityBansResponseBody[],
  liftedAtByBanId: Record<string, string>,
) {
  return uniqueBans(
    pages.flatMap(page =>
      page.results.flatMap(result => {
        const ban = page.community_bans[result.id]
        return ban ? [ban] : []
      }),
    ),
  ).map(ban => {
    const liftedAt = liftedAtByBanId[ban.id]
    return liftedAt ? { ...ban, lifted_at: ban.lifted_at ?? liftedAt } : ban
  })
}

function uniqueBans(bans: CommunityBanSummary[]): CommunityBanSummary[] {
  return [...new Map<string, CommunityBanSummary>(bans.map(ban => [ban.id, ban] as const)).values()]
}

export function collectBanUsers(
  pages: CommunityBansResponseBody[],
): CommunityBansResponseBody['users'] {
  const users: CommunityBansResponseBody['users'] = {}
  for (const page of pages) Object.assign(users, page.users)
  return users
}
