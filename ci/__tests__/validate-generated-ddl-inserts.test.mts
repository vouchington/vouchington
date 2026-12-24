import { describe, expect, it } from 'vitest'
import {
  emptySchemaSnapshot,
  partitionedSnapshotTable,
} from '../../static-code-analysis/repo-file-policy/schema-snapshot-test-fixtures.mts'
import { checkReplay } from '../validate-generated-ddl-inserts.mts'

describe('generated INSERT replay checks', () => {
  it('reports unsafe and unparseable generators with their source locations', async () => {
    const catalog = emptySchemaSnapshot({ items: partitionedSnapshotTable() })
    const errors = await checkReplay(catalog, [
      { fileName: 'guarded.mts', sql: 'INSERT INTO items DEFAULT VALUES ON CONFLICT DO NOTHING;' },
      { fileName: 'unsafe.mts', sql: 'INSERT INTO items DEFAULT VALUES;' },
      { fileName: 'broken.mts', sql: 'INSERT INTO (' },
    ])
    expect(errors).toContainEqual(expect.stringContaining('unsafe.mts:1: INSERT must include'))
    expect(errors).toContainEqual(expect.stringMatching(/broken\.mts:1: .*could not be parsed/))
    expect(errors).not.toContainEqual(expect.stringContaining('guarded.mts'))
  })
})
