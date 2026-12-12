import { randomBytes } from 'node:crypto'
import { beforeAll, describe, expect, it } from 'vitest'
import { v7 as uuidv7 } from 'uuid'
import {
  createTestUser,
  getTestHostnameRow,
  getTestRelationDeletedAt,
  insertTestPost,
  insertTestPostRelatedUrlBatch,
  insertTestUrlHostname,
} from '@voucha/test-helpers'
import type { HostnameBlockCleanupCursor } from '@queues/background/enqueues/hostname-blocking-jobs'
import { getEntityRelationUrlTables } from '@services/entity-relations/url-tables'
import type { PrivateUser } from '@voucha/types/entities/user'
import { blockHostname } from './block-hostname.mts'
import {
  getHostnameBlockCleanupOperation,
  type HostnameBlockCleanupOperation,
} from './cleanup-operation.mts'
import { projectNextHostnameBlockSubdomainPage } from './cleanup-subdomains.mts'
import { softDeleteNextBlockedHostnameRelationPage } from './soft-delete-relation-page.mts'
import { unblockHostname } from './unblock-hostname.mts'

describe('blockHostname', () => {
  let administrator: PrivateUser

  beforeAll(async () => {
    administrator = (await createTestUser({ administrator: true })) as PrivateUser
  })

  it('rejects a missing hostname', async () => {
    await expect(blockHostname(administrator.id, uuidv7())).rejects.toMatchObject({ status: 404 })
  })

  it('blocks and introduces only the target before returning a durable pending operation', async () => {
    const hostname = randomHostname()
    const childHostname = `child.${hostname}`
    const [hostnameId, childId] = await Promise.all([
      insertTestUrlHostname({ id: uuidv7(), hostname, is_blocked: false }),
      insertTestUrlHostname({ id: uuidv7(), hostname: childHostname, is_blocked: false }),
    ])

    const result = await blockHostname(administrator.id, hostnameId)
    const [target, child, operation] = await Promise.all([
      getTestHostnameRow(hostnameId),
      getTestHostnameRow(childId),
      getHostnameBlockCleanupOperation(result.operation_id),
    ])

    expect(result).toEqual({ operation_id: expect.any(String), status: 'pending', totals: null })
    expect(target).toMatchObject({ is_blocked: true, blocked_by_id: administrator.id })
    expect(target?.publicly_introduced_at).toBeInstanceOf(Date)
    expect(child).toMatchObject({ is_blocked: false, publicly_introduced_at: null })
    expect(operation).toMatchObject({
      hostnameId,
      blockedHostnameCount: 1,
      softDeletedRelationCount: 0,
      completedAt: null,
    })
  })

  it('reuses the first active block operation', async () => {
    const hostnameId = await insertTestUrlHostname({ hostname: randomHostname() })
    const first = await blockHostname(administrator.id, hostnameId)
    const repeated = await blockHostname(administrator.id, hostnameId)

    expect(repeated).toEqual(first)
  })

  it('attaches a child admitted before projection to the parent cleanup root', async () => {
    const rootHostname = randomHostname()
    const childHostname = `child.${rootHostname}`
    const [rootId, childId, creator] = await Promise.all([
      insertTestUrlHostname({ hostname: rootHostname }),
      insertTestUrlHostname({ hostname: childHostname }),
      createTestUser({ username: `child-before-projection-${randomToken()}` }),
    ])
    const postId = await insertTestPost({
      title: `Child before projection ${randomToken()}`,
      slug: `child-before-projection-${randomToken()}`,
      createdById: creator.id,
      markdown: 'test',
    })
    const urlId = uuidv7()
    await insertTestPostRelatedUrlBatch({
      postIds: [postId],
      urlIds: [urlId],
      hostname: childHostname,
      hostnameId: childId,
      createdById: creator.id,
    })

    const parent = await blockHostname(administrator.id, rootId)
    const child = await blockHostname(administrator.id, childId)

    expect(child.operation_id).toBe(parent.operation_id)
    await expect(getHostnameBlockCleanupOperation(parent.operation_id)).resolves.toMatchObject({
      blockedHostnameCount: 2,
    })
    await completeAdmittedCleanup(parent.operation_id)
    await expect(getTestRelationDeletedAt(postId, urlId)).resolves.toBeInstanceOf(Date)
  })

  it('rejects unblock until accepted cleanup completes, then leaves new relations alone', async () => {
    const hostname = randomHostname()
    const [hostnameId, childHostnameId] = await Promise.all([
      insertTestUrlHostname({ hostname }),
      insertTestUrlHostname({ hostname: `child.${hostname}` }),
    ])
    const result = await blockHostname(administrator.id, hostnameId)
    const introducedAt = (await getTestHostnameRow(hostnameId))?.publicly_introduced_at

    await expect(unblockHostname(administrator.id, hostnameId)).rejects.toMatchObject({
      status: 409,
      message: 'Hostname cleanup is still in progress. Try unblocking again after it completes.',
    })
    expect((await getTestHostnameRow(hostnameId))?.is_blocked).toBe(true)

    const initial = await getHostnameBlockCleanupOperation(result.operation_id)
    const projection = await projectNextHostnameBlockSubdomainPage(
      result.operation_id,
      initial!.progress,
      undefined,
      10,
    )
    expect((await getTestHostnameRow(childHostnameId))?.is_blocked).toBe(true)
    await expect(unblockHostname(administrator.id, childHostnameId)).rejects.toMatchObject({
      status: 409,
    })

    const completed = await completeCleanupOperation(projection.operation!, projection.cursor)
    await unblockHostname(administrator.id, hostnameId)

    const creator = await createTestUser({ username: `post-unblock-${randomToken()}` })
    const postId = await insertTestPost({
      title: `Post-unblock relation ${randomToken()}`,
      slug: `post-unblock-relation-${randomToken()}`,
      createdById: creator.id,
      markdown: 'test',
    })
    const urlId = uuidv7()
    await insertTestPostRelatedUrlBatch({
      postIds: [postId],
      urlIds: [urlId],
      hostname,
      hostnameId,
      createdById: creator.id,
    })
    const staleCleanup = await softDeleteNextBlockedHostnameRelationPage(
      completed.blockId,
      completed.progress,
      { stage: 'relations' },
      { hostname: 10, url: 10, relation: 10 },
    )

    expect(await getTestRelationDeletedAt(postId, urlId)).toBeNull()
    expect(staleCleanup.deleted).toBe(0)
    expect(await getTestHostnameRow(hostnameId)).toMatchObject({
      is_blocked: false,
      publicly_introduced_at: introducedAt,
    })
  })
})

async function completeAdmittedCleanup(blockId: string): Promise<HostnameBlockCleanupOperation> {
  const initial = await getHostnameBlockCleanupOperation(blockId)
  const projection = await projectNextHostnameBlockSubdomainPage(
    blockId,
    initial!.progress,
    undefined,
    10,
  )
  return completeCleanupOperation(projection.operation!, projection.cursor)
}

async function completeCleanupOperation(
  initialOperation: HostnameBlockCleanupOperation,
  initialCursor: HostnameBlockCleanupCursor,
): Promise<HostnameBlockCleanupOperation> {
  let operation = initialOperation
  let cursor = initialCursor
  const maximumPages = getEntityRelationUrlTables().length + 8
  for (
    let page = 0;
    page < maximumPages && !operation.completedAt && cursor.stage === 'relations';
    page += 1
  ) {
    const result = await softDeleteNextBlockedHostnameRelationPage(
      operation.blockId,
      operation.progress,
      cursor,
      { hostname: 10, url: 10, relation: 10 },
    )
    operation = result.operation!
    cursor = result.cursor
  }
  expect(operation.completedAt).toBeInstanceOf(Date)
  return operation
}

function randomHostname(): string {
  return `block-test-${randomBytes(6).toString('hex')}.example.com`
}

function randomToken(): string {
  return randomBytes(6).toString('hex')
}
