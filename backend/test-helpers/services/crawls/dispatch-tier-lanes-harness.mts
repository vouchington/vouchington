import { randomUUID } from 'node:crypto'
import { afterEach, beforeAll, expect, onTestFinished } from 'vitest'
import { getMaxUuidv7ForDate } from '@modules/utils'
import type { PrivateUser } from '@voucha/types/entities/user'
import { updateUrlHostname } from '../../../services/urls-hostnames/update.mts'
import { createTestUser } from '../../entities/users.mts'
import { insertTestUrlDirect } from '../../entities/urls.mts'
import { deleteTestRobotsTxtCache, setTestRobotsTxtCache } from '../../entities/dispatch.mts'

export function useDispatchTierLanesHarness() {
  let user!: PrivateUser
  let ownedHostnames: string[] = []

  beforeAll(async () => {
    user = await createTestUser()
  })

  afterEach(async () => {
    if (ownedHostnames.length > 0) await deleteTestRobotsTxtCache(...ownedHostnames)
    ownedHostnames = []
  })

  function ownedUrlWindow(size: number, options?: { earliestEpoch?: boolean }) {
    const startMs = options?.earliestEpoch ? Date.UTC(1970, 0, 2) : Date.UTC(1971, 0, 1)
    const endMs = options?.earliestEpoch ? Date.UTC(1970, 6, 1) : Date.UTC(2021, 0, 1)
    const historicalRangeMs = endMs - startMs
    const time = new Date(
      startMs +
        Number(
          BigInt(`0x${randomUUID().replaceAll('-', '').slice(0, 12)}`) % BigInt(historicalRangeMs),
        ),
    )
    const upperId = getMaxUuidv7ForDate(time)
    const upper = BigInt(`0x${upperId.replaceAll('-', '')}`)
    const idAtOffset = (offset: number) => {
      const hex = (upper - BigInt(offset)).toString(16).padStart(32, '0')
      return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
    }
    return {
      ids: Array.from({ length: size }, (_, index) => idAtOffset(size - index - 1)),
      cursor: {
        sweepStartedAt: new Date(time.getTime() + 1).toISOString(),
        afterId: idAtOffset(size),
      },
    }
  }

  async function createTestUrl(hostname: string, pathname: string, id: string) {
    await setTestRobotsTxtCache(hostname, 'User-agent: *\nAllow: /')
    if (!ownedHostnames.includes(hostname)) ownedHostnames = [...ownedHostnames, hostname]
    const url = await insertTestUrlDirect(user.id, `https://${hostname}${pathname}`, { id })
    expect(url).toBeTruthy()
    await updateUrlHostname(url!.hostname.id, { is_crawlable: true })
    onTestFinished(async () => {
      await updateUrlHostname(url!.hostname.id, { is_crawlable: false })
    })
    return url!
  }

  return {
    getUser: () => user,
    trackHostname: (hostname: string) => {
      if (!ownedHostnames.includes(hostname)) ownedHostnames = [...ownedHostnames, hostname]
    },
    ownedUrlWindow,
    createTestUrl,
  }
}
