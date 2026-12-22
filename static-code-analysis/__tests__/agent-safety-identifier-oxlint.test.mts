import { spawnSync } from 'node:child_process'
import { mkdtempDisposableSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

describe('Agent response safety identifiers', () => {
  it('requires a safety identifier on imported agent response calls', () => {
    using agent = mkdtempDisposableSync(join(tmpdir(), 'voucha-agent-'))
    const helper = "import { createOpenAIResponse } from '@modules/openai-utils/create-response'"
    const client =
      "import { getOpenAIClient } from '@modules/openai-utils/client'\nconst client = getOpenAIClient()"
    writeFileSync(
      join(agent.path, 'helper.mts'),
      `${helper}\nawait createOpenAIResponse({ model })`,
    )
    writeFileSync(
      join(agent.path, 'client.mts'),
      `${client}\nawait client.responses.create({ model })`,
    )
    writeFileSync(
      join(agent.path, 'identified.mts'),
      `${helper}
${client}
await createOpenAIResponse({ model, safety_identifier: userId })
await client.responses.create({ model, safety_identifier: userId })
`,
    )
    const result = spawnSync(
      resolve('node_modules/.bin/oxlint'),
      ['--config', resolve('backend/agents/.oxlintrc.json'), '--format', 'json', '.'],
      { cwd: agent.path, encoding: 'utf8' },
    )
    expect(result.error).toBeUndefined()
    expect(result.status).toBe(1)
    const { diagnostics } = JSON.parse(result.stdout) as {
      diagnostics: Array<{ code: string; filename: string }>
    }
    expect(
      diagnostics
        .filter(({ code }) => code === 'no-mistakes(require-options-on-imported-call)')
        .map(({ filename }) => filename)
        .toSorted(),
    ).toEqual(['client.mts', 'helper.mts'])
  })
})
