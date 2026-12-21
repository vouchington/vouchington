import type { Context } from '@jongleberry/api-server'
import onError from '@modules/on-error'
import { hasGlobalPrivacyControlHeaders } from '@modules/utils'
import type { DeviceAndSessionTokenResult } from '@services/jwt-session/types'
import { mergeRecentlyViewed } from '@services/recently-viewed'
import { advertiseDbscRegistration } from './dbsc-registration-helpers.mts'

/** Called only after credential completion, never during renewal or account linking. */
export async function completeSignIn(
  ctx: Context,
  login: DeviceAndSessionTokenResult,
  previous: { sid: string; uid: string | null } | null,
): Promise<void> {
  const userId = login.sessionToken.payload.uid
  if (previous && !previous.uid && userId && !hasGlobalPrivacyControlHeaders(ctx.req.headers)) {
    const cutoff = performance.timeOrigin + performance.now()
    try {
      await mergeRecentlyViewed(userId, previous.sid, cutoff).catch((err: unknown) => {
        // The transfer marker makes a lost response safe to retry at the original cutoff.
        onError(err instanceof Error ? err : new Error(String(err)))
        return mergeRecentlyViewed(userId, previous.sid, cutoff)
      })
    } catch (err) {
      // A cache outage must not invalidate an already committed sign-in.
      onError(err instanceof Error ? err : new Error(String(err)))
    }
  }
  await advertiseDbscRegistration(ctx, login.deviceToken)
}
