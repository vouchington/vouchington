import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempDisposableSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const wrapper = fileURLToPath(new URL('../run-squawk.mts', import.meta.url))
const config = fileURLToPath(new URL('../../.squawk.toml', import.meta.url))
const bin = fileURLToPath(new URL('../../node_modules/.bin', import.meta.url))
const addAndValidate = `
  ALTER TABLE examples ADD CONSTRAINT examples_owner_fkey
    FOREIGN KEY (owner_id) REFERENCES owners(id) NOT VALID;
  ALTER TABLE examples VALIDATE CONSTRAINT examples_owner_fkey;
`

function checkMigration(sql: string) {
  using root = mkdtempDisposableSync(join(tmpdir(), 'voucha-squawk-'))
  const migrations = join(root.path, 'backend/data-stores/psql/migrations')
  mkdirSync(migrations, { recursive: true })
  copyFileSync(config, join(root.path, '.squawk.toml'))
  writeFileSync(join(migrations, 'fixture.sql'), sql)

  const result = spawnSync(process.execPath, [wrapper], {
    cwd: root.path,
    encoding: 'utf8',
    env: { ...process.env, PATH: [bin, process.env.PATH ?? ''].join(delimiter) },
  })
  if (result.error) throw result.error
  return result
}

describe('Squawk fixed migrations', () => {
  it('rejects a top-level transaction around a fixed migration', () => {
    const result = checkMigration(`${addAndValidate}\nBEGIN WORK;\nCOMMIT;`)

    expect(result.status).toBe(1)
    expect(result.stderr).toContain('transaction-nesting')
    expect(result.stderr).not.toContain('constraint-missing-not-valid')
  })

  it('rejects a standalone top-level COMMIT', () => {
    const result = checkMigration('COMMIT;')

    expect(result.status).toBe(1)
    expect(result.stdout).toContain('transaction-nesting')
  })

  it('allows PL/pgSQL blocks and quoted keywords', () => {
    const result = checkMigration(`DO $$ BEGIN NULL; END $$; SELECT 'BEGIN; COMMIT;';`)

    expect(result.status).toBe(0)
  })

  it('allows adding and validating a constraint in the migration transaction', () => {
    const result = checkMigration(addAndValidate)

    expect(result.status).toBe(0)
  })
})
