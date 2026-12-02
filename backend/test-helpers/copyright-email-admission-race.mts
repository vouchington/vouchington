import type pg from 'pg'
import { writePool } from '@data-stores/psql'
import { appendCopyrightEmailIntakeRecommendation } from '../services/copyright-notices/email-recommendations.mts'
import { admitCopyrightEmailCorrespondence } from '../services/copyright-notices/email-correspondence-admission.mts'
import { runPoolObservationExclusively } from 'vouchington-tooling/postgres-test-faults'

/** Keep the recommendation's intake write open while admission starts acquiring its link. */
export async function admitCopyrightEmailWithConcurrentRecommendation(
  admissionInput: Parameters<typeof admitCopyrightEmailCorrespondence>[0],
) {
  return runPoolObservationExclusively(async () => {
    const recommendationWritten = Promise.withResolvers<void>()
    const admissionAtLink = Promise.withResolvers<void>()
    const restorations = new Map<pg.PoolClient, () => void>()
    let held = false
    let requested = false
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
        if (
          typeof statement !== 'object' ||
          statement === null ||
          !('text' in statement) ||
          typeof statement.text !== 'string' ||
          !('values' in statement) ||
          !Array.isArray(statement.values) ||
          !statement.values.includes(admissionInput.intakeId)
        )
          return Reflect.apply(original, client, args)
        const pending = Reflect.apply(original, client, args)
        if (statement.text.includes('/* admitCopyrightEmailCorrespondence:lock */')) {
          requested = true
          admissionAtLink.resolve()
        }
        if (
          !held &&
          statement.text.includes('/* appendCopyrightEmailIntakeRecommendation:current */')
        ) {
          held = true
          return Promise.resolve(pending).then(async result => {
            recommendationWritten.resolve()
            await admissionAtLink.promise
            return result
          })
        }
        return pending
      }) as pg.PoolClient['query']
      Object.defineProperty(client, 'query', { configurable: true, writable: true, value: query })
    }
    writePool.on('acquire', observe)
    const recommendation = appendCopyrightEmailIntakeRecommendation({
      intakeId: admissionInput.intakeId,
      inputSha256: Buffer.alloc(32, 6),
      promptVersion: 'test-concurrent-admission-v1',
      model: 'test-model',
      structuredOutput: { summary: 'Agent output concurrent with staff admission.' },
    })
    void recommendation
      .then(() => {
        if (!held)
          recommendationWritten.reject(new Error('Recommendation never updated its intake'))
      })
      .catch((err: unknown) => recommendationWritten.reject(err))
    let admission: ReturnType<typeof admitCopyrightEmailCorrespondence> | undefined
    try {
      await recommendationWritten.promise
      admission = admitCopyrightEmailCorrespondence(admissionInput)
      void admission
        .then(() => {
          if (!requested)
            admissionAtLink.reject(new Error('Admission never requested the source link lock'))
        })
        .catch((err: unknown) => admissionAtLink.reject(err))
      const [result, stored] = await Promise.all([admission, recommendation])
      return { admission: result, recommendationStored: stored }
    } finally {
      admissionAtLink.resolve()
      await Promise.allSettled([admission, recommendation])
      writePool.off('acquire', observe)
      for (const restore of restorations.values()) restore()
    }
  })
}
