import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { shutdownDataStoresForOneOffCommand } from '@data-stores/graceful-shutdown'
import { electedRelationMetadata } from '@services/users/relation-impact-targets'
import {
  cleanupRetainedRelationIdentities,
  readRetainedRelationCleanupCursors,
} from '@services/data-retention/cleanup-retained-relation-identities'

let receipt: Record<string, unknown> = { state: 'started', stage: 'resource-boundary' }
let failed = false
let originalError: unknown
try {
  assert.equal(
    process.env.CI,
    'true',
    'Fresh-bootstrap acceptance requires the job-owned CI PostgreSQL service',
  )
  receipt = { ...receipt, stage: 'before' }
  const before = await readRetainedRelationCleanupCursors()
  receipt = { ...receipt, before }
  assert.deepEqual(before, [], 'Bootstrap cursors must be empty; never clear an existing database')
  const names = electedRelationMetadata.map(row => row.table_name)
  receipt = { ...receipt, names }
  assert.ok(names.length > 0)
  const expectedRows = names.toSorted().map(entity_relation => ({
    entity_relation,
    cursor_subject_id: null,
    cursor_relation_id: null,
  }))
  const expectedPages = names.map(relationTable => ({
    relationTable,
    scanned: 0,
    deleted: 0,
    hasMore: false,
  }))
  receipt = { ...receipt, stage: 'create' }
  const created = await cleanupRetainedRelationIdentities()
  receipt = { ...receipt, created, stage: 'after-create-read' }
  const after = await readRetainedRelationCleanupCursors()
  receipt = { ...receipt, after, stage: 'after-create-assert' }
  assert.deepEqual(created, expectedPages)
  assert.deepEqual(
    after.toSorted((a, b) =>
      a.entity_relation < b.entity_relation ? -1 : a.entity_relation > b.entity_relation ? 1 : 0,
    ),
    expectedRows,
  )
  receipt = { ...receipt, stage: 'replay' }
  const replayed = await cleanupRetainedRelationIdentities()
  receipt = { ...receipt, replayed, stage: 'after-replay-read' }
  const replay = await readRetainedRelationCleanupCursors()
  receipt = { ...receipt, replay, stage: 'after-replay-assert' }
  assert.deepEqual(replayed, expectedPages)
  assert.deepEqual(
    replay.toSorted((a, b) =>
      a.entity_relation < b.entity_relation ? -1 : a.entity_relation > b.entity_relation ? 1 : 0,
    ),
    expectedRows,
  )
  receipt = { ...receipt, state: 'passed', stage: 'complete' }
} catch (err) {
  failed = true
  originalError = err
  receipt = {
    ...receipt,
    state: 'failed',
    error:
      err instanceof Error
        ? { name: err.name, message: err.message, stack: err.stack }
        : { type: typeof err, message: String(err) },
  }
}
let cleanupErrors: readonly unknown[] = []
try {
  await mkdir('../artifacts', { recursive: true })
  await writeFile('../artifacts/retained-relation-bootstrap.json', JSON.stringify(receipt, null, 2))
} catch (err) {
  cleanupErrors = [err]
}
try {
  await shutdownDataStoresForOneOffCommand()
} catch (err) {
  cleanupErrors = [...cleanupErrors, err]
}
if (failed) throw originalError
if (cleanupErrors.length > 0)
  throw new AggregateError(cleanupErrors, 'Bootstrap receipt or shutdown failed')
