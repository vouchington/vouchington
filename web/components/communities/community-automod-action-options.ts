import type { useTranslations } from '@/lib/i18n/use-translations'
import type { CommunityAutomodActionSetting } from '@/types/api-responses'

type Translate = ReturnType<typeof useTranslations>

export const COMMUNITY_AUTOMOD_ACTIONS = [
  'record_only',
  'approve',
  'hold',
  'unpublish',
] as const satisfies readonly CommunityAutomodActionSetting[]

export function isCommunityAutomodActionSetting(
  value: string,
): value is CommunityAutomodActionSetting {
  return COMMUNITY_AUTOMOD_ACTIONS.some(action => action === value)
}

/** The short name of what a community prompt's flag does to a post. */
export function communityAutomodActionLabel(
  action: CommunityAutomodActionSetting,
  t: Translate,
): string {
  if (action === 'approve') {
    return t('extracted.communities.communityAutomodActionForm.approve_6a1d9f04')
  }
  if (action === 'hold') {
    return t('extracted.communities.communityAutomodActionForm.hold_8b0f2c41')
  }
  if (action === 'unpublish') {
    return t('extracted.communities.communityAutomodActionForm.unpublish_2db04a54')
  }
  return t('extracted.communities.communityAutomodActionForm.recordOnly_c9184072')
}

/** What a moderator should expect before choosing the action, including the consequence. */
export function communityAutomodActionDescription(
  action: CommunityAutomodActionSetting,
  t: Translate,
): string {
  if (action === 'approve') {
    return t(
      'extracted.communities.communityAutomodActionForm.approveAPostThatIsWaitingFor_b83c5e17',
    )
  }
  if (action === 'hold') {
    return t(
      'extracted.communities.communityAutomodActionForm.hideThePostUntilAModeratorApproves_4d7a9e12',
    )
  }
  if (action === 'unpublish') {
    return t(
      'extracted.communities.communityAutomodActionForm.removeThePostFromTheCommunityRight_215c4ec5',
    )
  }
  return t(
    'extracted.communities.communityAutomodActionForm.keepThePostPublishedTheFlagAppears_01b0cba0',
  )
}
