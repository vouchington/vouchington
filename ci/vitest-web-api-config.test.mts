import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { TestProjectInlineConfiguration } from 'vitest/config'
import { webProjects } from '../test-helpers/vitest-config/web-projects.mts'

describe('web-api package resolution', () => {
  it('loads the same Next.js Sentry entry as the Node server under bun test', () => {
    const project = webProjects.find(
      (entry): entry is TestProjectInlineConfiguration =>
        typeof entry === 'object' && 'test' in entry && entry.test?.name === 'web-api',
    )
    const aliases = project?.resolve?.alias
    if (!aliases || !('@sentry/nextjs' in aliases))
      throw new Error('Missing the web-api Sentry alias')

    const webRequire = createRequire(resolve('web/package.json'))
    const server = execFileSync('node', ['-p', "require.resolve('@sentry/nextjs')"], {
      cwd: 'web',
      encoding: 'utf8',
    }).trim()
    expect(webRequire.resolve(aliases['@sentry/nextjs'])).toBe(server)
  })
})
