import { execFile } from 'node:child_process'
import { mkdir, stat, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { promisify } from 'node:util'
import { describe, expect, it } from 'vitest'

import {
  makeWorktreeDir,
  initializeBashArgs,
  runInitializeHelperStatus,
} from '../test-helpers/initialize.mts'

const execFileAsync = promisify(execFile)

async function runHelper({ cwd, script, home }: { cwd: string; script: string; home?: string }) {
  const result = await execFileAsync('bash', initializeBashArgs(script), {
    cwd,
    env: {
      ...process.env,
      HOME: home ?? dirname(cwd),
    },
  })

  return result.stdout.trim()
}

async function fileExists(filePath: string): Promise<boolean> {
  try {
    await stat(filePath)
    return true
  } catch {
    return false
  }
}

describe('initialize cache cleanup helpers', () => {
  describe('clear_dev_caches', () => {
    it('removes the Wrangler state, Wrangler runtime, and Next.js cache directories when present', async () => {
      const cwd = await makeWorktreeDir('feature-clear-dev-caches')
      const wranglerState = join(cwd, 'cloudflare-worker', '.wrangler', 'state')
      const wranglerRuntime = join(cwd, 'cloudflare-worker', '.wrangler', 'runtime')
      const nextCache = join(cwd, 'web', '.next')
      await mkdir(wranglerState, { recursive: true })
      await writeFile(join(wranglerState, 'sentinel'), '1')
      await mkdir(wranglerRuntime, { recursive: true })
      await writeFile(join(wranglerRuntime, 'sentinel'), '1')
      await mkdir(nextCache, { recursive: true })
      await writeFile(join(nextCache, 'sentinel'), '1')

      await runHelper({
        cwd,
        script: `clear_dev_caches "cloudflare-worker/.wrangler/state" "cloudflare-worker/.wrangler/runtime" "web/.next"`,
      })

      expect(await fileExists(wranglerState)).toBe(false)
      expect(await fileExists(wranglerRuntime)).toBe(false)
      expect(await fileExists(nextCache)).toBe(false)
    })

    it('is a no-op when the cache directories are absent', async () => {
      const cwd = await makeWorktreeDir('feature-clear-dev-caches-absent')

      const result = await runInitializeHelperStatus({
        cwd,
        script: `clear_dev_caches "cloudflare-worker/.wrangler/state" "cloudflare-worker/.wrangler/runtime" "web/.next"`,
      })

      expect(result.code).toBe(0)
      expect(await fileExists(join(cwd, 'cloudflare-worker'))).toBe(false)
      expect(await fileExists(join(cwd, 'web'))).toBe(false)
    })

    it('skips a path that exists as a file rather than a directory', async () => {
      const cwd = await makeWorktreeDir('feature-clear-dev-caches-file')
      await mkdir(join(cwd, 'web'), { recursive: true })
      const filePath = join(cwd, 'web', '.next')
      await writeFile(filePath, 'not-a-directory')

      await runHelper({
        cwd,
        script: `clear_dev_caches "web/.next"`,
      })

      expect(await fileExists(filePath)).toBe(true)
    })
  })
})
