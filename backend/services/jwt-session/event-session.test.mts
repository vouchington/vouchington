import { describe, expect, it } from 'vitest'
import { v7 } from 'uuid'
import { createTestUserDirect } from '@voucha/test-helpers/entities/users'
import { createDeviceAndSessionTokens } from './create.mts'
import { resolveEventSession } from './event-session.mts'
import { revokeSessionKeys, revokeUserSessionsBefore } from './session-revocation-keys.mts'

describe('event session attribution', () => {
  it.each(['session', 'user'])('discards attribution after %s revocation', async scope => {
    const { id: uid } = await createTestUserDirect()
    const sid = v7()
    const { deviceToken, sessionToken } = await createDeviceAndSessionTokens({
      uid,
      sid,
      did: v7(),
    })
    const resolve = () =>
      resolveEventSession(deviceToken.token, sessionToken.token, undefined, undefined)
    expect(await resolve()).toEqual({ sid, uid })
    if (scope === 'session') await revokeSessionKeys([sid])
    else await revokeUserSessionsBefore(uid, deviceToken.payload.iat)
    const anonymous = await resolve()
    expect(anonymous.uid).toBeNull()
    expect(anonymous.sid).not.toBe(sid)
  })
})
