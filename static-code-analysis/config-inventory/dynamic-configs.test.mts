import { rm } from 'node:fs/promises'
import { describe, expect, it, onTestFinished } from 'vitest'

import { makeRepoFixture } from '../test-helpers/config-inventory/repo-fixture.mts'
import { collectDynamicConfigReferences } from './dynamic-configs.mts'

async function collect(files: Record<string, string>) {
  const { ctx, dir } = await makeRepoFixture(files)
  onTestFinished(() => rm(dir, { recursive: true, force: true }))
  return Object.fromEntries(await collectDynamicConfigReferences(dir, ctx.trackedFiles))
}

describe('collectDynamicConfigReferences', () => {
  it('collects constructor keys, including string constants and the storage prefix', async () => {
    const file = 'backend/services/example/config.mts'
    expect(
      await collect({
        [file]: `const LOCAL_KEY = 'dynamic-config:constant-ns'
new DynamicConfig({ key: 'example-ns', fieldTypes: {}, defaultFields: {} })
new DynamicConfig({ key: LOCAL_KEY })
`,
      }),
    ).toEqual({
      [file]: [
        { namespace: 'example-ns', kind: 'definition' },
        { namespace: 'constant-ns', kind: 'definition' },
      ],
    })
  })

  it('ignores nested keys and commented-out constructors', async () => {
    const file = 'backend/services/example/config.mts'
    expect(
      await collect({
        [file]: `// new DynamicConfig({ key: 'commented-ns' })
new DynamicConfig({ fields: { key: 'nested-ns' }, key: 'real-ns' })
`,
      }),
    ).toEqual({ [file]: [{ namespace: 'real-ns', kind: 'definition' }] })
  })

  it.each(['defineDynamicConfigNamespace', 'defineBoundedWorkNamespace'])(
    'collects %s namespaces from registry files only',
    async callee => {
      const source = `${callee}({ namespace: 'registered-ns', fields: {} })\n`
      const registry = 'backend/services/dynamic-config-admin/registry.mts'
      const sidecar = 'backend/services/dynamic-config-admin/registry-entries.mts'
      const registered = [{ namespace: 'registered-ns', kind: 'registry' }]
      expect(
        await collect({
          [registry]: source,
          [sidecar]: source,
          'backend/services/example/config.mts': source,
        }),
      ).toEqual({ [registry]: registered, [sidecar]: registered })
    },
  )

  it('skips test, mock and non-.mts files', async () => {
    const source = "new DynamicConfig({ key: 'skipped-ns' })\n"
    expect(
      await collect({
        'backend/services/example/config.ts': source,
        'backend/services/example/config.test.mts': source,
        'backend/services/example/config.mock.mts': source,
      }),
    ).toEqual({})
  })

  it('fails on a definition whose key it cannot read', async () => {
    const file = 'backend/services/example/config.mts'
    await expect(
      collect({
        [file]: `import { IMPORTED_KEY } from './keys.mts'
new DynamicConfig({ key: IMPORTED_KEY })
new DynamicConfig({ fields: {} })
`,
      }),
    ).rejects.toThrow(
      `DynamicConfig keys must be static strings in the same file:\n${file}:2: imported-value\n${file}:3: missing-property`,
    )
  })

  it('accepts a registry wrapper that passes its namespace through', async () => {
    const file = 'backend/services/dynamic-config-admin/registry-wrapper.mts'
    expect(
      await collect({
        [file]:
          'export const wrap = (namespace: string) => defineDynamicConfigNamespace({ namespace })\n',
      }),
    ).toEqual({})
  })

  it('fails instead of dropping configs from a file it cannot parse', async () => {
    await expect(
      collect({ 'backend/services/example/config.mts': "new DynamicConfig({ key: 'broken' " }),
    ).rejects.toThrow('Could not read DynamicConfig calls:\nbackend/services/example/config.mts')
  })
})
