import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

const repoRoot = fileURLToPath(new URL('..', import.meta.url))

type RenovatePackageRule = {
  automerge?: boolean
}

function readRepoFile(path: string): string {
  return readFileSync(`${repoRoot}/${path}`, 'utf8')
}

describe('dependency update configuration', () => {
  it('requires human merge decisions for dependency-bot PRs', () => {
    const renovate = JSON.parse(readRepoFile('renovate.json')) as {
      automerge?: boolean
      platformAutomerge?: boolean
      packageRules?: RenovatePackageRule[]
    }

    expect(renovate.automerge).toBe(false)
    expect(renovate.platformAutomerge).toBeUndefined()
    expect((renovate.packageRules ?? []).every(rule => rule.automerge !== true)).toBe(true)
    expect(existsSync(`${repoRoot}/.github/workflows/dependabot-pr-automerge.yml`)).toBe(false)
  })
})
