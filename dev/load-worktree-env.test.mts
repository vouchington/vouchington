import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { loadWorktreeEnv } from './load-worktree-env.mts'

describe('loading the worktree .env', () => {
  let root: string

  beforeEach(async () => {
    vi.stubEnv('CI', undefined)
    vi.stubEnv('DATABASE_URL', undefined)
    vi.stubEnv('WORKTREE_DIR', undefined)
    root = await mkdtemp(join(tmpdir(), 'worktree-env-'))
    await writeFile(
      join(root, '.env'),
      "DATABASE_URL='postgres://localhost/voucha-example'\nWORKTREE_DIR=example\n",
    )
  })

  afterEach(async () => {
    vi.unstubAllEnvs()
    await rm(root, { force: true, recursive: true })
  })

  it('sets the missing variables', () => {
    loadWorktreeEnv(root)
    expect(process.env.DATABASE_URL).toBe('postgres://localhost/voucha-example')
    expect(process.env.WORKTREE_DIR).toBe('example')
  })

  it.each([
    ['CI', 'true'],
    ['DATABASE_URL', 'postgres://localhost/voucha-other'],
  ])('reads nothing when %s is set', (name, value) => {
    vi.stubEnv(name, value)
    loadWorktreeEnv(root)
    expect(process.env[name]).toBe(value)
    expect(process.env.WORKTREE_DIR).toBeUndefined()
  })

  it('does nothing before the worktree is initialized', () => {
    loadWorktreeEnv(join(root, 'missing'))
    expect(process.env.DATABASE_URL).toBeUndefined()
  })
})
