import { execFile as execFileCallback } from 'node:child_process'
import { copyFile, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { promisify } from 'node:util'

import { parse as parseJsonc } from 'jsonc-parser'
import { describe, expect, it } from 'vitest'
import { keyboardProbes, metaChord } from './oxlint-keyboard-fixtures.mts'

const execFile = promisify(execFileCallback)

// Nested configs drop the root overrides, and a later override replaces an earlier one's options,
// so exercise paths with the same linter as the CI gate.
const configs = [
  '.oxlintrc.json',
  '.oxlintrc.react.json',
  'backend/agents/.oxlintrc.json',
  'backend/scripts/.oxlintrc.json',
  'backend/services/crawler-rss/.oxlintrc.json',
  'backend/test-helpers/entities/.oxlintrc.json',
  'cloudflare-worker/.oxlintrc.json',
  'email-templates/.oxlintrc.json',
  'playwright/.oxlintrc.json',
  'web/.oxlintrc.json',
]

type Rules = { 'no-restricted-imports'?: unknown[] }
type OxlintConfig = { rules?: Rules; overrides?: Array<{ rules?: Rules }> }

const chatSource = `declare const client: any
client.chat.completions.create({})
process.exit(1)
`
const memberSource = `declare const cache: any
export const { invalidate } = cache
cache.invalidateMany()
`
const fanoutSource = `declare const streams: any[]
declare function drain(stream: any): Promise<void>
export async function writeBookmarksCsv() {
  await Promise.all(streams.map(drain))
}
export async function writeEntityRelationsCsv() {
  await Promise.all(streams.map(drain))
  for (const stream of streams) await drain(stream)
}
export async function unrelated() {
  await Promise.all(streams.map(drain))
}
`
const importSource = `import { spawn } from 'node:child_process'
import { paginateListObjectsV2 } from '@aws-sdk/client-s3'
export const raw = await import('valkyries/dynamic-config')
export { paginateListObjectsV2, spawn }
`
const regexSource = `export const trailing = /-+$/
export const nested = /^(a+)+$/
`
const envSource = `process.env.ENVIRONMENT = 'test'
`
// One awaited call per listed module under test, while the transaction is open and after it commits.
const heldClientSource = (
  beforeCalls: string,
) => `import { beginTransaction } from '@data-stores/psql'
import { createJsonProvider } from '@modules/model-providers'
import { fetch as undiciFetch } from 'undici/index.js'
import { getAndDelete } from 'valkyries'
export async function run() {
  await using query = await beginTransaction()
  ${beforeCalls}
  await createJsonProvider()
  await undiciFetch(url, { dispatcher })
  await getAndDelete('key')
}
`
const heldSource = heldClientSource('await query(sql)')
const committedSource = heldClientSource('await query.commit()')

const enqueueFakeSource = `import { vi } from 'vitest'
export const fakes = [vi.fn<Deps['enqueueNext']>(), vi.fn<typeof queues.enqueueEmail>()]
export const allowed = [vi.fn(), vi.fn<Deps['sendEmail']>()]
`
const paginationSource = `export function response(rows, limit, options) {
  const hasNextPage = rows.length === limit
  const hasNext = options.pageSize <= rows.length
  const page = { has_next_page: rows.length === 100 }
  const helper = { hasNextPage: getEffectiveLimit(options) === rows.length }
  return { hasNextPage, hasNext, page, helper }
}
`
const continuationSource = `export function batch(rows, limit) {
  const hasMore = rows.length === limit
  return { hasMore, hasNextPage: rows.length > limit, hasNext: rows.length === limit + 1 }
}
`
const voidedLocatorSource = `import { test } from '../helpers/test.mts'

test('opens', async ({ page }) => {
  void page.getByRole('button', { name: 'Go' })
})
`

const chat = 'forbidden-member-chains: chat.completions'
const exit = 'forbidden-member-chains: process.exit'
const read = 'restricted-member-reads'
const fanout = 'no-eager-promise-fanout'
const enqueueFake = 'test-no-typed-enqueue-fake'
const pagination = 'pagination-no-exact-limit-has-next'
const voidedLocator = 'playwright-no-voided-locator'
const slowRegexes = ['no-super-linear-backtracking', 'no-super-linear-move']
const held = 'postgres-no-external-call-while-holding-client'
const simpleRules = [
  read,
  fanout,
  held,
  enqueueFake,
  voidedLocator,
  metaChord,
  pagination,
  ...slowRegexes,
]
const env = 'forbidden-member-chains: process.env.ENVIRONMENT'
const paginate = 'restricted-api-usage: paginate'
const dynamicConfig = 'restricted-api-usage: dynamic-config'
const childProcess = 'restricted-api-usage: child_process'
const sdk = 'restricted-api-usage: model SDK'
const sdkSource = `import * as OpenAI from 'openai'
import type { Message } from '@anthropic-ai/sdk/resources/messages'
`
const apiBans = [
  [sdk, 'model SDKs'],
  [paginate, 'paginators'],
  [dynamicConfig, 'registered-key'],
  [childProcess, 'child processes'],
] as const

const backendProbes = [
  'backend/services/probe',
  'backend/agents',
  'backend/scripts',
  'backend/services/crawler-rss',
  'backend/test-helpers/entities',
].flatMap((dir): Array<[string, string, string[]]> => [
  [`${dir}/held-client.mts`, heldSource, [held, held, held]],
  [`${dir}/committed-client.mts`, committedSource, []],
  [`${dir}/page.mts`, paginationSource, Array<string>(4).fill(pagination)],
  [`${dir}/continuation.mts`, continuationSource, []],
])

const unsafeEnum = 'no-unsafe-enum-assignment'
const enumSource = `enum Status { Ready = 1 }
export function asStatus(value: number): Status {
  const status: Status = value
  return status
}
`

const probes: Array<[path: string, source: string, expected: string[]]> = [
  ...backendProbes,
  ...keyboardProbes,
  ['backend/services/probe/status.mts', enumSource, [unsafeEnum]],
  ['web/lib/status.ts', enumSource, [unsafeEnum]],
  ['backend/services/probe/sdk.mts', sdkSource, [sdk, sdk]],
  ['backend/modules/queue-errors/rate-limit.mts', sdkSource, [sdk, sdk]],
  ['backend/modules/scheduled-job-manifest/types.mts', sdkSource, [sdk, sdk]],
  ['backend/api/v1/probe/sdk.mts', sdkSource, [sdk, sdk]],
  ['backend/agents/sdk.mts', sdkSource, [sdk, sdk]],
  ['backend/scripts/sdk.mts', sdkSource, [sdk, sdk]],
  ['backend/services/crawler-rss/sdk.mts', sdkSource, [sdk, sdk]],
  ['backend/test-helpers/entities/sdk.mts', sdkSource, []],
  ['backend/modules/openai-utils/sdk.mts', sdkSource, []],
  ['backend/modules/model-providers/sdk.mts', sdkSource, []],
  ['backend/services/probe/sdk.test.mts', sdkSource, []],
  ['backend/api/probe/page.mts', paginationSource, Array<string>(4).fill(pagination)],
  ['backend/api/probe/continuation.mts', continuationSource, [pagination]],
  ['backend/api/probe/page.test.mts', paginationSource, []],
  ['backend/services/probe/page.test.mts', paginationSource, []],
  ['backend/types/probe.mts', chatSource, [chat]],
  ['backend/services/probe/probe.mts', chatSource, [chat, exit]],
  ['backend/services/crawler-rss/probe.mts', chatSource, [chat, exit]],
  ['backend/agents/probe.mts', chatSource, [chat]],
  ['backend/scripts/probe.mts', chatSource, [chat]],
  ['backend/test-helpers/entities/probe.mts', chatSource, [chat]],
  ['backend/services/probe/probe.test.mts', memberSource, [read, read]],
  ['backend/services/crawler-rss/probe.test.mts', memberSource, [read, read]],
  ['backend/agents/probe.test.mts', memberSource, [read, read]],
  ['backend/scripts/probe.test.mts', memberSource, [read, read]],
  ['backend/test-helpers/entities/members.mts', memberSource, [read, read]],
  ['integration-tests/probe.mts', memberSource, [read, read]],
  ['playwright/tests/probe.spec.mts', memberSource, [read, read]],
  ['playwright/global-setup.mts', memberSource, []],
  ['backend/services/probe/members.mts', memberSource, []],
  ['backend/services/account-data-requests/export.mts', fanoutSource, [fanout, fanout]],
  ['backend/services/probe/imports.mts', importSource, [paginate, dynamicConfig, childProcess]],
  [
    'backend/services/crawler-rss/imports.mts',
    importSource,
    [paginate, dynamicConfig, childProcess],
  ],
  ['backend/services/probe/imports.ts', importSource, [dynamicConfig, childProcess]],
  ['backend/services/probe/imports.test.mts', importSource, [paginate, dynamicConfig]],
  ['backend/agents/imports.mts', importSource, [paginate, dynamicConfig]],
  ['backend/scripts/imports.mts', importSource, [paginate, dynamicConfig]],
  ['backend/test-helpers/entities/imports.mts', importSource, [paginate, dynamicConfig]],
  ['backend/agents/imports.test.mts', importSource, [paginate, dynamicConfig]],
  ['backend/test-helpers/entities/imports.test.mts', importSource, [paginate, dynamicConfig]],
  ['backend/workers/probe/fake.test.mts', enqueueFakeSource, [enqueueFake, enqueueFake]],
  ['backend/services/crawler-rss/fake.test.mts', enqueueFakeSource, [enqueueFake, enqueueFake]],
  ['backend/services/probe/fake.mts', enqueueFakeSource, []],
  ['playwright/tests/voided.spec.mts', voidedLocatorSource, [voidedLocator]],
  ['backend/services/probe/env.test.mts', envSource, [env]],
  ['backend/services/crawler-rss/env.test.mts', envSource, [env]],
  ['backend/agents/env.test.mts', envSource, [env]],
  ['backend/scripts/env.test.mts', envSource, [env]],
  ['backend/test-helpers/entities/__tests__/env.mts', envSource, [env]],
  ['backend/services/probe/regex.mts', regexSource, slowRegexes],
  ['backend/services/crawler-rss/regex.mts', regexSource, slowRegexes],
  ['backend/agents/regex.mts', regexSource, slowRegexes],
  ['cloudflare-worker/src/regex.mts', regexSource, slowRegexes],
  ['lambdas/shared/regex.mts', regexSource, slowRegexes],
  ['ts-shared/utils/regex.mts', regexSource, slowRegexes],
  ['email-templates/regex.tsx', regexSource, slowRegexes],
  ['web/lib/regex.ts', regexSource, slowRegexes],
  ['web/public/regex.js', regexSource, slowRegexes],
  ['web/components/regex.tsx', regexSource, slowRegexes],
  ['backend/services/probe/regex.test.mts', regexSource, []],
  ['backend/scripts/regex.mts', regexSource, []],
]

describe('effective Oxlint rules', () => {
  it('enforces scoped bans under type-aware Bun lint', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'oxlint-effective-rules-'))
    try {
      await symlink(resolve('node_modules'), join(dir, 'node_modules'))
      const files = [...configs, ...probes.map(([path]) => path)]
      await Promise.all(files.map(path => mkdir(join(dir, dirname(path)), { recursive: true })))
      await Promise.all(configs.map(path => copyFile(path, join(dir, path))))
      await Promise.all(probes.map(([path, source]) => writeFile(join(dir, path), source)))

      await writeFile(
        join(dir, 'tsconfig.json'),
        JSON.stringify({
          // The enum probes use only primitive types. Keep installed types out of this fixture.
          compilerOptions: { strict: true, noLib: true, types: [] },
        }),
      )
      const { stdout } = await execFile(
        'bun',
        ['lint', '--no-script', '--type-aware', '--format=json', ...probes.map(([path]) => path)],
        { cwd: dir },
      ).catch((err: unknown) => {
        // Only the expected lint findings may produce a nonzero exit.
        if (!(err instanceof Error) || !('code' in err) || err.code !== 1) throw err
        if (!('stdout' in err) || typeof err.stdout !== 'string') throw err
        return { stdout: err.stdout }
      })
      const { diagnostics } = JSON.parse(stdout) as {
        diagnostics: Array<{ code: string; filename: string; message: string }>
      }

      const reported = probes.map(([path]) => [
        path,
        diagnostics
          .filter(diagnostic => diagnostic.filename === path)
          .flatMap(({ code, message }) => {
            const rule = code.slice(code.indexOf('(') + 1, -1)
            if (rule === unsafeEnum) return [rule]
            if (simpleRules.includes(rule)) return [rule]
            if (rule === 'restricted-api-usage') {
              return apiBans.filter(([, text]) => message.includes(text)).map(([name]) => name)
            }
            if (rule !== 'forbidden-member-chains') return []
            if (message.includes('ENVIRONMENT')) return [env]
            return [`${rule}: ${message.includes('Chat') ? 'chat.completions' : 'process.exit'}`]
          })
          .toSorted(),
      ])
      expect(reported).toEqual(probes.map(([path, , expected]) => [path, expected.toSorted()]))
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  // An override replaces the root options, so a nested copy has to carry every root ban.
  it('keeps every root restricted import in each nested override', async () => {
    const [root, ...nested] = await Promise.all(
      configs.map(async path => parseJsonc(await readFile(path, 'utf8')) as OxlintConfig),
    )
    const rootBans = root!.rules!['no-restricted-imports']!.slice(1)
    const overrides = nested
      .flatMap(config => config.overrides ?? [])
      .flatMap(override => {
        const options = override.rules?.['no-restricted-imports']
        return options ? [options.slice(1)] : []
      })
    expect(overrides).not.toHaveLength(0)
    for (const bans of overrides) expect(bans).toEqual(expect.arrayContaining(rootBans))
  })
})
