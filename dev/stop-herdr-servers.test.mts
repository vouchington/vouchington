import { existsSync, mkdirSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { launchServers, readState } from './herdr-servers.mts'
import { launchLockDir } from './launch-lock.mts'
import { stopServers } from './stop-herdr-servers.mts'
import { createFakeHerdr } from './test-helpers/fake-herdr.mts'

describe('stopping under the launch lock', () => {
  let root: string

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'voucha-stop-herdr-'))
  })

  afterEach(async () => {
    await rm(root, { force: true, recursive: true })
  })

  const log = () => {}
  const launch = (fake: ReturnType<typeof createFakeHerdr>) =>
    launchServers({ herdr: fake.herdr, root, focus: false, verbose: false, log })

  it('fails without touching the state while a launch holds the lock', () => {
    const fake = createFakeHerdr({ root, openWorkspaceId: 'wMain' })
    launch(fake)
    mkdirSync(launchLockDir(root))
    fake.calls.length = 0

    expect(() => stopServers({ herdr: fake.herdr, root, caller: {}, log })).toThrow(
      'Another ./dev/servers is running',
    )
    expect(fake.calls).toEqual([])
    expect(readState(root)).toBeDefined()
  })

  it('releases the lock before scheduling the deferred close', () => {
    const fake = createFakeHerdr({ root, openWorkspaceId: 'wMain' })
    launch(fake)
    const { tabs } = readState(root)!
    let lockedAtSchedule: boolean | undefined
    stopServers({
      herdr: fake.herdr,
      root,
      caller: { tabId: tabs.backend, paneId: 'p1' },
      log,
      pid: 300,
      parentOf: pid => (pid === 300 ? 200 : pid === 200 ? 100 : undefined),
      deferClose: () => {
        lockedAtSchedule = existsSync(launchLockDir(root))
      },
    })
    expect(lockedAtSchedule).toBe(false)
  })
})
