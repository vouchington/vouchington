import type pg from 'pg'
import { writePool } from '@data-stores/psql'
import { createTestUser } from './index.mts'
import { appendCopyrightEmailIntakeRecommendation } from '../services/copyright-notices/email-recommendations.mts'
import { rejectCopyrightEmailCorrespondence } from '../services/copyright-notices/email-correspondence-rejection.mts'
import { purgeCopyrightCase } from '../services/copyright-notices/retention-case-purge-page.mts'
import { publishCopyrightCasePurgeCoverage } from './services/copyright-notices/retention-case-purge-fixture.mts'
import { linkCopyrightEmailIntakeToNotice } from './copyright-email-intake-link.mts'
import { runPoolObservationExclusively } from '@vouchington/postgres/testing'

/** Commit a real link after the writer reads its absent link, before it takes the intake lock. */
export async function appendCopyrightEmailAfterConcurrentLink(
  input: Parameters<typeof appendCopyrightEmailIntakeRecommendation>[0],
  noticeId: string,
  purged: boolean,
): Promise<boolean> {
  const moderator = purged ? await createTestUser({ extraRoles: ['moderator'] }) : null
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
        const ownsLinkRead =
          !linked &&
          typeof statement === 'object' &&
          statement !== null &&
          'text' in statement &&
          typeof statement.text === 'string' &&
          statement.text.includes('/* appendCopyrightEmailIntakeRecommendation:link */') &&
          'values' in statement &&
          Array.isArray(statement.values) &&
          statement.values.includes(input.intakeId)
        const pending = Reflect.apply(original, client, args)
        if (!ownsLinkRead) return pending
        linked = true
        return Promise.resolve(pending).then(async result => {
          const inserted = await linkCopyrightEmailIntakeToNotice({
            intakeId: input.intakeId,
            noticeId,
            linkKind: 'thread',
          })
          if (!inserted) throw new Error('Expected owned concurrent thread link')
          if (moderator) {
            await rejectCopyrightEmailCorrespondence({
              currentUser: moderator,
              intakeId: input.intakeId,
              kind: 'supplement',
              recommendationId: null,
              manualFallbackReason: 'Resolved before purge race.',
              rationale: 'No correspondence remains pending.',
            })
            await publishCopyrightCasePurgeCoverage(noticeId)
            const purgeOutcome = await purgeCopyrightCase(
              noticeId,
              new Date('2100-01-01T12:00:00.000Z'),
            )
            if (purgeOutcome !== true)
              throw new Error(`Expected notice purge, got ${String(purgeOutcome)}`)
          }
          return result
        })
      }) as pg.PoolClient['query']
      Object.defineProperty(client, 'query', { configurable: true, writable: true, value: query })
    }
    writePool.on('acquire', observe)
    try {
      const result = await appendCopyrightEmailIntakeRecommendation(input)
      if (!linked) throw new Error('Email writer never read the owned initial link')
      return result
    } finally {
      writePool.off('acquire', observe)
      for (const restore of restorations.values()) restore()
    }
  })
}
