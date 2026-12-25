import { describe, expect, it } from 'vitest'

import { setupRepoFilePolicyTest } from '../test-helpers/repo-file-policy-fixtures.mts'
import { migrationTableNames } from './migration-table-policy.mts'

describe('migration constraint guard', () => {
  const { makeRepo, run, track } = setupRepoFilePolicyTest()

  it('accepts paired NOT VALID and VALIDATE CONSTRAINT statements', async () => {
    const dir = await makeRepo()
    await track(
      dir,
      'backend/data-stores/psql/migrations/0999-valid-constraint.sql',
      [
        'ALTER TABLE children ADD CONSTRAINT fk_children_parent -- fk-index-guard-allow: unrelated fixture, not testing FK indexing',
        '  FOREIGN KEY (parent_post_id) REFERENCES parents(id) ON DELETE CASCADE NOT VALID;',
        'ALTER TABLE children VALIDATE CONSTRAINT fk_children_parent;',
      ].join('\n'),
    )
    await expect(run(dir)).resolves.toEqual({ stdout: 'All checks passed.' })
  })

  it('reports the stored polymorphic target at its column after a UTF-8 comment', async () => {
    const dir = await makeRepo()
    const migration = 'backend/data-stores/psql/migrations/0999-polymorphic.sql'
    await track(
      dir,
      migration,
      `-- Café\nCREATE TABLE public."Targets" (\n  entity_type text NOT NULL,\n  entity_id uuid NOT NULL\n);`,
    )
    await expect(run(dir)).rejects.toMatchObject({
      code: 1,
      stdout: expect.stringContaining(
        `file=${migration},line=3::polymorphic entity_type/entity_id targets`,
      ),
    })
  })

  it('collects only migration table declarations for generated-column freshness', async () => {
    const dir = await makeRepo()
    const migration = 'backend/data-stores/psql/migrations/0999-tables.sql'
    const configDriven = 'backend/data-stores/psql/config-driven/0999-tables.sql'
    await Promise.all([
      track(
        dir,
        migration,
        'CREATE TABLE IF NOT EXISTS migrated_generated (id uuid);\n' +
          'CREATE TABLE public."QuotedName" (id uuid);',
      ),
      track(dir, configDriven, 'CREATE TABLE config_driven (id uuid);'),
    ])

    expect(await migrationTableNames(dir, [migration, configDriven])).toEqual(
      new Set(['migrated_generated', 'QuotedName']),
    )
  })

  it('rejects partial table facts when a migration contains malformed SQL', async () => {
    const dir = await makeRepo()
    const migration = 'backend/data-stores/psql/migrations/0999-broken.sql'
    await track(dir, migration, 'CREATE TABLE ok (id uuid); CREATE TABLE broken (')
    await expect(migrationTableNames(dir, [migration])).rejects.toThrow(migration)
  })

  it('permits generated entity columns backed by a concrete foreign key', async () => {
    const dir = await makeRepo()
    await track(
      dir,
      'backend/data-stores/psql/migrations/0999-generated-target.sql',
      `CREATE TABLE targets (
        topic_id uuid REFERENCES topics(id),
        entity_type text GENERATED ALWAYS AS ('topic') STORED,
        entity_id uuid GENERATED ALWAYS AS (topic_id) STORED
      );`,
    )
    await expect(run(dir)).resolves.toEqual({ stdout: 'All checks passed.' })
  })
})
