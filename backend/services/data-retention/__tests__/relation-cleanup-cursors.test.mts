import { describe, expect, it, vi } from 'vitest'
import { randomUUID } from 'node:crypto'
import { v7 } from 'uuid'
import { listRetainedRelationPage } from '../list-retained-relation-page.mts'
import { electedRelationMetadata } from '@services/users/relation-impact-targets'
import { withTestRetainedRelationCleanupReservation } from '../../../test-helpers/entities/retained-relation-cursors.mts'

function retainedRootFamily(subjectType: string): 'user' | 'post' | 'topic' | 'rss_feed_item' {
  if (
    subjectType === 'user' ||
    subjectType === 'post' ||
    subjectType === 'topic' ||
    subjectType === 'rss_feed_item'
  )
    return subjectType
  throw new Error(`Relation cursor test cannot seed ${subjectType} roots`)
}

describe('retained relation cleanup cursors', () => {
  it('rejects an unmapped relation before issuing a cursor query', () => {
    const query = vi.fn<() => never>(() => {
      throw new Error('Unexpected cursor query')
    })
    expect(() => listRetainedRelationPage(query, 'relation__unknown', [v7(), v7(), 2])).toThrow(
      RangeError,
    )
    expect(query).not.toHaveBeenCalled()
  })

  it('ensures all family cursors and reuses them on replay while leaving foreign tuples', async () => {
    await withTestRetainedRelationCleanupReservation(
      async ({
        insertRoot: insertTestRetainedIdentityRoot,
        insertRelation: insertTestRetainedRelationIdentity,
        hasRelation: hasTestRetainedRelationIdentity,
        cleanup: cleanupRetainedRelationIdentities,
        cursorNames: getRetainedRelationCleanupCursors,
      }) => {
        const fixtures: {
          table: string
          ownedSubjectId: string
          ownedRelationId: string
          foreignSubjectId: string
          foreignRelationId: string
        }[] = []
        const roots = new Map<string, { ownedId: string; foreignId: string }>()
        for (const metadata of electedRelationMetadata) {
          const family = retainedRootFamily(metadata.subject_type)
          let root = roots.get(family)
          if (!root) {
            root = { ownedId: v7(), foreignId: v7() }
            roots.set(family, root)
            await insertTestRetainedIdentityRoot(family, root.ownedId)
            await insertTestRetainedIdentityRoot(family, root.foreignId)
          }
          const fixture = {
            table: metadata.table_name,
            ownedSubjectId: root.ownedId,
            ownedRelationId: v7(),
            foreignSubjectId: root.foreignId,
            foreignRelationId: v7(),
          }
          fixtures.push(fixture)
          await insertTestRetainedRelationIdentity(
            fixture.table,
            fixture.ownedSubjectId,
            fixture.ownedRelationId,
          )
          await insertTestRetainedRelationIdentity(
            fixture.table,
            fixture.foreignSubjectId,
            fixture.foreignRelationId,
          )
        }
        const keysByTable = Object.fromEntries(
          fixtures.map(fixture => [
            fixture.table,
            [{ subjectId: fixture.ownedSubjectId, relationId: fixture.ownedRelationId }],
          ]),
        )
        const expectedNames = electedRelationMetadata.map(metadata => metadata.table_name)
        const created = await cleanupRetainedRelationIdentities(1, keysByTable, {
          ensureCursors: true,
        })
        expect(created).toEqual(
          expectedNames.map(relationTable => ({
            relationTable,
            scanned: 1,
            deleted: 1,
            hasMore: false,
          })),
        )
        const cursorNames = await getRetainedRelationCleanupCursors()
        expect(cursorNames.filter(name => expectedNames.includes(name)).toSorted()).toEqual(
          expectedNames.toSorted(),
        )
        for (const fixture of fixtures) {
          expect(
            await hasTestRetainedRelationIdentity(
              fixture.table,
              fixture.ownedSubjectId,
              fixture.ownedRelationId,
            ),
          ).toBe(false)
          expect(
            await hasTestRetainedRelationIdentity(
              fixture.table,
              fixture.foreignSubjectId,
              fixture.foreignRelationId,
            ),
          ).toBe(true)
        }
        const replayed = await cleanupRetainedRelationIdentities(1, keysByTable, {
          ensureCursors: true,
        })
        expect(replayed).toEqual(
          expectedNames.map(relationTable => ({
            relationTable,
            scanned: 0,
            deleted: 0,
            hasMore: false,
          })),
        )
        const replayNames = await getRetainedRelationCleanupCursors()
        expect(replayNames.filter(name => expectedNames.includes(name)).toSorted()).toEqual(
          expectedNames.toSorted(),
        )
        for (const fixture of fixtures) {
          expect(
            await hasTestRetainedRelationIdentity(
              fixture.table,
              fixture.ownedSubjectId,
              fixture.ownedRelationId,
            ),
          ).toBe(false)
          expect(
            await hasTestRetainedRelationIdentity(
              fixture.table,
              fixture.foreignSubjectId,
              fixture.foreignRelationId,
            ),
          ).toBe(true)
        }
      },
    )
  })

  it('walks each family own keys in order from the stored cursor', async () => {
    await withTestRetainedRelationCleanupReservation(async scope => {
      // Each subject is random in the highest id range, so no other row sorts between or after its
      // keys and the last page is reachable. The reservation rolls back the rows and the cursors.
      const nil = '00000000-0000-0000-0000-000000000000'
      const roots = new Map<string, string>()
      const fixtures: { table: string; subject: string; keys: [string, string, string] }[] = []
      for (const metadata of electedRelationMetadata) {
        const family = retainedRootFamily(metadata.subject_type)
        let subject = roots.get(family)
        if (!subject) {
          subject = `ffffffff-ffff-ffff${randomUUID().slice(18)}`
          roots.set(family, subject)
          await scope.insertRoot(family, subject)
        }
        const keys: [string, string, string] = [v7(), v7(), v7()]
        fixtures.push({ table: metadata.table_name, subject, keys })
        for (const relation of [keys[2], keys[0], keys[1]])
          await scope.insertRelation(metadata.table_name, subject, relation)
        await scope.setCursor(metadata.table_name, subject, nil)
      }

      for (const { table, subject, keys } of fixtures) {
        const all = await scope.listPage(table, [subject, nil, 3])
        expect(all.rows).toEqual(keys.map(id => ({ subject_id: subject, id })))
        const after = await scope.listPage(table, [subject, keys[0], 2])
        expect(after.rows).toEqual(keys.slice(1).map(id => ({ subject_id: subject, id })))
      }

      for (const step of [0, 1, 2]) {
        const isLastPage = step === 2
        expect(await scope.cleanup(1)).toEqual(
          fixtures.map(fixture => ({
            relationTable: fixture.table,
            scanned: 1,
            deleted: 1,
            hasMore: !isLastPage,
          })),
        )
        const cursors = await scope.cursorRows()
        for (const { table, subject, keys } of fixtures) {
          expect(cursors.find(row => row.entity_relation === table)).toEqual({
            entity_relation: table,
            cursor_subject_id: isLastPage ? null : subject,
            cursor_relation_id: isLastPage ? null : keys[step],
          })
          const remaining: boolean[] = []
          for (const id of keys) remaining.push(await scope.hasRelation(table, subject, id))
          expect(remaining).toEqual(keys.map((_, index) => index > step))
        }
      }
    })
  })
})
