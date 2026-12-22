import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import { loadGeneratedConfigDrivenSql } from '../../../../../ci/generated-ddl-inserts/load-generated-config-driven-sql.mts'
import {
  findFirstUuidv7CreatedAtViolation,
  readGeneratedStatements,
} from '../../../../test-helpers/data-stores/psql/config-driven/generated-ddl-schema-invariants.mts'

const configDrivenDir = fileURLToPath(new URL('..', import.meta.url))

// Outside a guarded DO block, these change or remove data on every deploy, even when a repeat succeeds.
async function readUnguardedChanges(sql: string): Promise<string[]> {
  const statements = await readGeneratedStatements(sql)
  return statements
    .filter(statement => statement.kind === 'alterTable' || statement.kind === 'drop')
    .map(statement => statement.sql)
}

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

  it('alters tables only inside guarded blocks and never drops objects at the top level', async () => {
    for (const { file, sql } of await loadGeneratedConfigDrivenSql(configDrivenDir)) {
      expect({ file, changes: await readUnguardedChanges(sql) }).toEqual({ file, changes: [] })
    }
  })

  it.each([
    'ALTER TABLE users DROP COLUMN IF EXISTS email;',
    'ALTER TABLE users ADD CHECK (length(username) > 0);',
    'DROP SEQUENCE IF EXISTS user_numbers;',
  ])('rejects %s at the top level', async sql => {
    expect(await readUnguardedChanges(sql)).toEqual([sql])
  })

  it('allows a guarded constraint', async () => {
    const sql = `DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'c') THEN
    ALTER TABLE users ADD CONSTRAINT c CHECK (true);
  END IF;
END $$;`
    expect(await readUnguardedChanges(sql)).toEqual([])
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
