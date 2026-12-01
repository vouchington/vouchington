import type { Metadata } from 'next'
import type { MessageKey } from '@ts-shared/ui-messages'
import { GET_USER_PROFILE_WITH_BIO, getUserProfile } from '@/lib/api/server/users'
import { isAdmin } from '@/lib/auth/account-type'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { getTranslations } from '@/lib/i18n/get-translations'
import { createNoIndexMetadata } from '@/lib/seo/metadata'
import { getUserLabel, isProfileOwner } from '@/lib/users/user-helpers'

export async function generateUserSubpageMetadata(
  idOrUsername: string,
  titleKey: MessageKey,
  options?: { ownerOnly?: boolean },
): Promise<Metadata> {
  const [profileData, currentUser] = options?.ownerOnly
    ? await Promise.all([getUserProfile(idOrUsername, GET_USER_PROFILE_WITH_BIO), getCurrentUser()])
    : [await getUserProfile(idOrUsername, GET_USER_PROFILE_WITH_BIO), null]

  if (!profileData) {
    return createNoIndexMetadata()
  }

  if (
    options?.ownerOnly &&
    !isProfileOwner(currentUser, profileData.user) &&
    !isAdmin(currentUser)
  ) {
    return createNoIndexMetadata()
  }

  const t = await getTranslations()
  const displayName = getUserLabel(profileData.user, t('shared.user.deletedUser'))
  return createNoIndexMetadata(t(titleKey, { name: displayName }))
}
