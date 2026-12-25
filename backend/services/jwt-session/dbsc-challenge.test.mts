import { describe, expect, it } from 'vitest'
import { createDbscTestSession } from '@voucha/test-helpers/dbsc-session'
import { refreshSessionState } from './flows.mts'
import { readSessionDeviceAuthority } from './device-authority.mts'
import {
  expireTestDbscChallenge,
  readTestDbscChallengeSecondsLeft,
} from '../../test-helpers/dbsc-challenge-rows.mts'

describe('device-bound session challenges', () => {
  it('accepts each challenge once', async () => {
    const fixture = await createDbscTestSession()
    const registered = await fixture.register()
    const nonce = await fixture.challenge(registered.dt)
    await expect(fixture.authorizeRefresh(registered.dt, nonce)).resolves.toMatchObject({
      sid: registered.sid,
    })
    expect(await readTestDbscChallengeSecondsLeft(registered.sid, nonce)).toBeNull()
    await expect(fixture.authorizeRefresh(registered.dt, nonce)).rejects.toMatchObject({
      status: 403,
      code: 'DBSC_PROOF_REQUIRED',
    })
  })

  it('retains binding through challenge expiry and accepts a fresh challenge', async () => {
    const fixture = await createDbscTestSession()
    const registered = await fixture.register()
    const nonce = await fixture.challenge(registered.dt)
    const secondsLeft = await readTestDbscChallengeSecondsLeft(registered.sid, nonce)
    expect(secondsLeft).toBeGreaterThan(240)
    expect(secondsLeft).toBeLessThanOrEqual(300)
    await expireTestDbscChallenge(registered.sid, nonce)
    await expect(fixture.authorizeRefresh(registered.dt, nonce)).rejects.toMatchObject({
      status: 403,
      code: 'DBSC_PROOF_REQUIRED',
    })
    expect(
      (await readSessionDeviceAuthority(registered.sid))!.device_bound_session_binding,
    ).toMatchObject({ publicKey: fixture.publicKey })
    const fresh = await fixture.challenge(registered.dt)
    const proof = await fixture.authorizeRefresh(registered.dt, fresh)
    await expect(
      refreshSessionState({ ...fixture.base, deviceToken: registered.dt, dbscProof: proof }),
    ).resolves.toMatchObject({ uid: fixture.user.id })
  })

  it('refuses an expired registration challenge and leaves the session unbound', async () => {
    const fixture = await createDbscTestSession()
    const sid = fixture.tokens.sessionToken.payload.sid
    await expireTestDbscChallenge(sid, fixture.nonce)
    await expect(fixture.authorizeRegistration()).rejects.toMatchObject({
      status: 400,
      code: 'DBSC_PROOF_INVALID',
    })
    expect((await readSessionDeviceAuthority(sid))!.device_bound_session_binding).toBeNull()
  })

  it('refuses a challenge issued to another session without using it up', async () => {
    const owner = await createDbscTestSession()
    const other = await createDbscTestSession()
    const ownerRegistered = await owner.register()
    const otherRegistered = await other.register()
    const nonce = await owner.challenge(ownerRegistered.dt)
    await expect(other.authorizeRefresh(otherRegistered.dt, nonce)).rejects.toMatchObject({
      status: 403,
      code: 'DBSC_PROOF_REQUIRED',
    })
    await expect(owner.authorizeRefresh(ownerRegistered.dt, nonce)).resolves.toMatchObject({
      sid: ownerRegistered.sid,
    })
  })

  it('renews an unbound session whose registration challenge expired', async () => {
    const fixture = await createDbscTestSession()
    await expireTestDbscChallenge(fixture.tokens.sessionToken.payload.sid, fixture.nonce)
    const refreshed = await refreshSessionState(fixture.base)
    expect(refreshed.uid).toBe(fixture.user.id)
    expect(
      (await readSessionDeviceAuthority(refreshed.sid))!.device_bound_session_binding,
    ).toBeNull()
  })

  it('serializes concurrent registrations against the same row', async () => {
    const fixture = await createDbscTestSession()
    const results = await Promise.allSettled([
      fixture.authorizeRegistration(),
      fixture.authorizeRegistration(),
    ])
    expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1)
    expect(results.filter(result => result.status === 'rejected')).toHaveLength(1)
    const winner = results.find(result => result.status === 'fulfilled')!
    if (winner.status !== 'fulfilled') throw new Error('No winning registration')
    await expect(
      refreshSessionState({ ...fixture.base, dbscProof: winner.value }),
    ).resolves.toMatchObject({ uid: fixture.user.id })
  })
})
