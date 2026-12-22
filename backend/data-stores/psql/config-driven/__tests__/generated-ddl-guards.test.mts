import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import { loadGeneratedConfigDrivenSql } from '../../../../../ci/generated-ddl-inserts/load-generated-config-driven-sql.mts'
import { findFirstUuidv7CreatedAtViolation } from '../../../../test-helpers/data-stores/psql/config-driven/generated-ddl-schema-invariants.mts'

const configDrivenDir = fileURLToPath(new URL('..', import.meta.url))

describe('config-driven generated DDL guards', () => {
  it('requires UUIDv7-keyed tables to derive created_at from id', async () => {
    const generatedSql = await loadGeneratedConfigDrivenSql(configDrivenDir)

    for (const { file, sql } of generatedSql) {
      expect({ file, violation: await findFirstUuidv7CreatedAtViolation(sql) }).toEqual({
        file,
        violation: null,
      })
    }
  })

  it('fails when config-driven generator modules do not export SQL generators', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'config-driven-ddl-guards-'))
    await writeFile(join(directory, '0000-not-a-generator.mts'), 'export default 1\n')

    await expect(loadGeneratedConfigDrivenSql(directory)).rejects.toThrow(
      '0000-not-a-generator.mts must export a default SQL generator',
    )

    const secondDirectory = await mkdtemp(join(tmpdir(), 'config-driven-ddl-guards-'))
    await writeFile(
      join(secondDirectory, '0000-not-sql.mts'),
      'export default function generateSql() { return 1 }\n',
    )

    await expect(loadGeneratedConfigDrivenSql(secondDirectory)).rejects.toThrow(
      '0000-not-sql.mts must generate SQL text',
    )
  })
})
