import { it, expect, describe } from 'vitest'
import { assertUrlsHaveNoBlockedHostnames } from './assert-hostname-not-blocked.mts'
import { insertTestUrlHostname, insertTestUrl } from '@voucha/test-helpers'

describe('assert-hostname-not-blocked', () => {
  it('assertUrlsHaveNoBlockedHostnames passes for non-blocked hostname', async () => {
    const random = Math.random().toString(36).slice(2, 10)
    const hostnameId = await insertTestUrlHostname({ hostname: `ok-${random}.example.com` })
    const urlId = await insertTestUrl({ url: `https://ok-${random}.example.com/page`, hostnameId })

    await expect(assertUrlsHaveNoBlockedHostnames([urlId])).resolves.toBeUndefined()
  })

  it('assertUrlsHaveNoBlockedHostnames throws 422 for blocked hostname', async () => {
    const random = Math.random().toString(36).slice(2, 10)
    const hostnameId = await insertTestUrlHostname({
      hostname: `blocked-${random}.example.com`,
      is_blocked: true,
    })
    const urlId = await insertTestUrl({
      url: `https://blocked-${random}.example.com/page`,
      hostnameId,
    })

    const error = await assertUrlsHaveNoBlockedHostnames([urlId]).catch((err: unknown) => err)
    expect(error).toHaveProperty('status', 422)
    expect(() => {
      throw error
    }).toThrow(/blocked/)
  })

  it('rejects an unprojected child of a blocked parent hostname', async () => {
    const random = Math.random().toString(36).slice(2, 10)
    const parent = `blocked-parent-${random}.example.com`
    await insertTestUrlHostname({ hostname: parent, is_blocked: true })
    const childHostnameId = await insertTestUrlHostname({
      hostname: `child.${parent}`,
      is_blocked: false,
    })
    const urlId = await insertTestUrl({
      url: `https://child.${parent}/page`,
      hostnameId: childHostnameId,
    })

    await expect(assertUrlsHaveNoBlockedHostnames([urlId])).rejects.toMatchObject({ status: 422 })
  })

  it('assertUrlsHaveNoBlockedHostnames passes for empty array', async () => {
    await expect(assertUrlsHaveNoBlockedHostnames([])).resolves.toBeUndefined()
  })
})
