import type { Translator } from '@ts-shared/ui-messages'
import type { User } from '@/types/user'

type LabelledUser = {
  /** Means the account exists unless `is_deleted` is true; public user views leave out deleted ones. */
  id?: string
  display_account?: { name?: string | null } | null
  username?: string | null
  /** Explicit deletion flag when a staff endpoint preserves the account id after deletion. */
  is_deleted?: boolean
}

/** New accounts have no username, so a missing name alone does not mean the account was deleted. */
export function getUserLabel(user: LabelledUser | null | undefined, t: Translator): string {
  const name = user?.display_account?.name || user?.username
  if (name) return name
  if (user?.is_deleted) return t('shared.user.deletedUser')
  return user?.id ? t('shared.user.unnamedUser') : t('shared.user.deletedUser')
}

export function isProfileOwner(
  currentUser: Pick<User, 'id' | 'username'> | null | undefined,
  user: Pick<User, 'id' | 'username'>,
): boolean {
  if (!currentUser) return false
  return (
    currentUser.id === user.id ||
    Boolean(
      currentUser.username &&
      user.username &&
      currentUser.username.toLowerCase() === user.username.toLowerCase(),
    )
  )
}
