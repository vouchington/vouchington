import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  insertTestFediverseInstance,
  insertTestUrlHostname,
  updateUrlHostnameBlocked,
} from '@voucha/test-helpers'
import { isFediverseServerBlocked } from './is-server-blocked.mts'

const uniqueHostname = () => `${randomUUID()}.example`

describe('isFediverseServerBlocked', () => {
  it('allows a server that is not in the directory', async () => {
    expect(await isFediverseServerBlocked(uniqueHostname())).toBe(false)
  })

  it('allows a listed server until an admin blocks it', async () => {
    const hostname = uniqueHostname()
    await insertTestFediverseInstance(hostname)

    expect(await isFediverseServerBlocked(hostname)).toBe(false)
  })

  it.each([
    ['the server itself', (hostname: string) => hostname],
    ['a subdomain', (hostname: string) => `new.social.${hostname}`],
    ['another spelling of the hostname', (hostname: string) => `${hostname.toUpperCase()}.`],
  ])('blocks %s', async (_, spelling) => {
    const hostname = uniqueHostname()
    await insertTestFediverseInstance(hostname, 'blocked')

    expect(await isFediverseServerBlocked(spelling(hostname))).toBe(true)
  })

  it('follows a site-wide block of the server or a parent domain', async () => {
    const hostname = uniqueHostname()
    const hostnameId = await insertTestUrlHostname({ hostname })
    await updateUrlHostnameBlocked(hostnameId, true)

    expect(await isFediverseServerBlocked(hostname)).toBe(true)
    expect(await isFediverseServerBlocked(`social.${hostname}`)).toBe(true)

    await updateUrlHostnameBlocked(hostnameId, false)
    expect(await isFediverseServerBlocked(`social.${hostname}`)).toBe(false)
  })

  it('does not block a hostname that only ends in the same letters', async () => {
    const hostname = uniqueHostname()
    await insertTestFediverseInstance(hostname, 'blocked')

    expect(await isFediverseServerBlocked(`not${hostname}`)).toBe(false)
  })

  it('treats an unreadable hostname as blocked', async () => {
    expect(await isFediverseServerBlocked('')).toBe(true)
  })
})
