import { describe, expect, it } from 'vitest'
import { v7 } from 'uuid'
import { withTwoOpenTransactionsForTest } from '@voucha/test-helpers/two-open-transactions'
import { electedRelationMetadata } from '@services/users/relation-impact-targets'
import {
  hasTestRetainedRelationIdentity,
  insertTestRetainedIdentityRoot,
  insertTestRetainedRelationIdentity,
} from '@voucha/test-helpers'
import { cleanupRetainedRelationIdentities } from '../cleanup-retained-relation-identities.mts'

describe('concurrent retained relation cleanup', () => {
  it('deletes a retained relation once when two runs delete the same tuple', async () => {
    const metadata = electedRelationMetadata.find(item => item.subject_type === 'user')!
    const subjectId = v7()
    const relationId = v7()
    await insertTestRetainedIdentityRoot('user', subjectId)
    const keys = { [metadata.table_name]: [{ subjectId, relationId }] }
    await withTwoOpenTransactionsForTest(async (first, second) => {
      await insertTestRetainedRelationIdentity(metadata.table_name, subjectId, relationId)
      const firstRun = await cleanupRetainedRelationIdentities(10, keys, { query: first })
      expect(firstRun).toMatchObject([{ deleted: 1 }])

      // The uncommitted delete leaves the tuple visible to the second scan.
      const secondRun = await cleanupRetainedRelationIdentities(10, keys, { query: second })
      expect(secondRun).toMatchObject([{ scanned: 1, deleted: 0 }])
      await first.commit()
      await second.commit()
    })
    expect(await hasTestRetainedRelationIdentity(metadata.table_name, subjectId, relationId)).toBe(
      false,
    )
  })
})
