import type pg from 'pg'
import { writePool } from '@data-stores/psql'
import { appendCopyrightEmailIntakeRecommendation } from '../services/copyright-notices/email-recommendations.mts'
import { linkCopyrightEmailIntakeToNotice } from './copyright-email-intake-link.mts'
import { markTestCopyrightNoticeErasedAndCommit } from './copyright-email-manual-association.mts'
import { runPoolObservationExclusively } from 'vouchington-tooling/postgres-test-faults'

/** Commit a real link after the source read, before the writer inserts the recommendation. */
export async function appendCopyrightEmailAfterConcurrentLink(
  input: Parameters<typeof appendCopyrightEmailIntakeRecommendation>[0],
  noticeId: string,
  erased: boolean,
): Promise<boolean> {
  return runPoolObservationExclusively(async () => {
    let linked = false
    const restorations = new Map<pg.PoolClient, () => void>()
    const observe = (client: pg.PoolClient) => {
      if (restorations.has(client)) return
      const descriptor = Object.getOwnPropertyDescriptor(client, 'query')
      const original = client.query
      restorations.set(client, () => {
        if (descriptor) Object.defineProperty(client, 'query', descriptor)
        else Reflect.deleteProperty(client, 'query')
      })
      const query = ((...args: unknown[]) => {
        const statement = args[0]
        const writesRecommendation =
          !linked &&
          typeof statement === 'object' &&
          statement !== null &&
          'text' in statement &&
          typeof statement.text === 'string' &&
          statement.text.includes('/* appendCopyrightEmailIntakeRecommendation:identity */') &&
          'values' in statement &&
          Array.isArray(statement.values) &&
          statement.values.includes(input.intakeId)
        if (!writesRecommendation) return Reflect.apply(original, client, args)
        linked = true
        const linkThenWrite = async () => {
          const inserted = await linkCopyrightEmailIntakeToNotice({
            intakeId: input.intakeId,
            noticeId,
            linkKind: 'thread',
          })
          if (!inserted) throw new Error('Expected owned concurrent thread link')
          if (erased) await markTestCopyrightNoticeErasedAndCommit(noticeId)
          return Reflect.apply(original, client, args)
        }
        return linkThenWrite()
      }) as pg.PoolClient['query']
      Object.defineProperty(client, 'query', { configurable: true, writable: true, value: query })
    }
    writePool.on('acquire', observe)
    try {
      const result = await appendCopyrightEmailIntakeRecommendation(input)
      if (!linked) throw new Error('Email writer never inserted its recommendation identity')
      return result
    } finally {
      writePool.off('acquire', observe)
      for (const restore of restorations.values()) restore()
    }
  })
}
