import { randomUUID } from 'node:crypto'
import { describe, it, expect } from 'vitest'
import { assertUrlsAreNotReferralLinks } from './assert-urls-are-not-referral-links.mts'
import {
  createReferralProgramFixture,
  createTestUserDirect,
  insertTestUrl,
  insertTestUrlHostname,
} from '@voucha/test-helpers'

const randomSuffix = () => randomUUID().replaceAll('-', '')

describe('assertUrlsAreNotReferralLinks', () => {
  it('no-op when urlIds is empty', async () => {
    await expect(assertUrlsAreNotReferralLinks([])).resolves.toBeUndefined()
  })

  it('resolves when no URL matches a referral program rule', async () => {
    const suffix = randomSuffix()
    const hostnameId = await insertTestUrlHostname({
      hostname: `not-referral-${suffix}.example.com`,
    })
    const urlId = await insertTestUrl({
      url: `https://not-referral-${suffix}.example.com/article`,
      hostnameId,
    })

    await expect(assertUrlsAreNotReferralLinks([urlId])).resolves.toBeUndefined()
  })

  it('throws 422 when a URL matches an enabled referral program rule', async () => {
    const suffix = randomSuffix()
    const user = await createTestUserDirect({ username: `aunrl-${suffix}` })
    const fixture = await createReferralProgramFixture({
      createdById: user.id,
      randomSuffix: suffix,
      hostname: `aunrl-rule-${suffix}.example.com`,
      pathname: '/ref/%',
    })
    const hostnameId = await insertTestUrlHostname({ hostname: fixture.hostname })
    const urlId = await insertTestUrl({
      url: `https://${fixture.hostname}/ref/abc`,
      hostnameId,
    })

    const error = await assertUrlsAreNotReferralLinks([urlId]).catch((err: unknown) => err)
    expect(error).toHaveProperty('status', 422)
    expect(() => {
      throw error
    }).toThrow(/referral/i)
  })

  it('throws 422 when only one URL in the batch is a referral link', async () => {
    const suffix = randomSuffix()
    const fixture = await createReferralProgramFixture({
      randomSuffix: suffix,
      createdById: (await createTestUserDirect({ username: `aunrl-batch-${suffix}` })).id,
      hostname: `aunrl-batch-${suffix}.example.com`,
      pathname: '/ref/%',
    })

    const okHostnameId = await insertTestUrlHostname({
      hostname: `aunrl-batch-ok-${suffix}.example.com`,
    })
    const okUrlId = await insertTestUrl({
      url: `https://aunrl-batch-ok-${suffix}.example.com/article`,
      hostnameId: okHostnameId,
    })

    const refHostnameId = await insertTestUrlHostname({ hostname: fixture.hostname })
    const refUrlId = await insertTestUrl({
      url: `https://${fixture.hostname}/ref/code`,
      hostnameId: refHostnameId,
    })

    const error = await assertUrlsAreNotReferralLinks([okUrlId, refUrlId]).catch(
      (err: unknown) => err,
    )
    expect(error).toHaveProperty('status', 422)
    expect(() => {
      throw error
    }).toThrow(/referral/i)
  })
})
