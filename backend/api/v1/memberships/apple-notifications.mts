import app from '../../app.mts'
import type { Context } from '@jongleberry/api-server'
import { getAppleMembershipContexts } from '@voucha/config/membership-providers'
import {
  createAppleNotificationVerifier,
  ingestAppleAppStoreNotification,
  InvalidAppleNotificationError,
} from '@services/memberships/apple'
import { parseJsonBody, validateRequestContract } from '../../response-helpers.mts'

// Specialized ingress (server-to-server webhook): Apple signs the payload as a JWS. Its
// signature and shape (400 on failure) are verified before the open JSON carrier contract
// is recorded and anything is persisted.
app.route('/api/v1/memberships/apple-app-store/notifications').post(async (ctx: Context) => {
  const evidence = await parseJsonBody(ctx, '32kb')
  // Try only configured verifiers. Nothing is persisted until both signed envelopes match.
  const [ios, mac] = getAppleMembershipContexts()
  const ingest = (context: NonNullable<typeof ios>) =>
    ingestAppleAppStoreNotification({
      evidence,
      environment: context.environment,
      applicationId: context.applicationId,
      onVerified: () =>
        validateRequestContract(ctx, 'POST:/api/v1/memberships/apple-app-store/notifications', {
          body: evidence,
        }),
      verifier: createAppleNotificationVerifier(context),
    })
  try {
    const notification = await ingest(ios!).catch((err: unknown) => {
      if (!mac || !(err instanceof InvalidAppleNotificationError)) throw err
      return ingest(mac)
    })
    ctx.setStatus(notification.replayed ? 200 : 202)
    ctx.json({ received: true })
    return
  } catch (err) {
    if (!(err instanceof InvalidAppleNotificationError)) throw err
  }
  ctx.throw(400, new InvalidAppleNotificationError().message)
})
