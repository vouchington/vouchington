import type {
  NotificationText,
  NotificationTranslate,
  Source,
} from './render-notification-types.mts'

/** The referral signup notice, whose body counts the recipient's referrals. */
export function referralSignupText(
  t: NotificationTranslate,
  notification: Source,
  withUser: (base: string) => string,
): NotificationText {
  const count = Number(notification.params.referral_count ?? 0)
  return {
    title: withUser('notifications.kind.referral_signup'),
    body: t(`notifications.kind.referral_signup.body.${count === 1 ? 'one' : 'other'}`, { count }),
  }
}
