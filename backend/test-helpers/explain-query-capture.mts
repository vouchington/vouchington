import { type PoolClient, writePool } from '@data-stores/psql'
import { checkoutPoolClient } from '@data-stores/psql/checkout-pool-client'
import { runWithCapturedQueries } from './explain-analyze.mts'

/** Exercise native pool queries while a caller-owned capture adapter is installed. */
export async function runRawPoolCaptureProbe(
  installCapture: () => () => void,
  callbackError?: Error,
): Promise<{
  beforeRestore: Array<{ text: string; values: readonly unknown[] }>
  afterRestore: Array<{ text: string; values: readonly unknown[] }>
  reacquiredSameClient: boolean
  sameWrapperAfterReacquire: boolean
  restoredOriginalQuery: boolean
  error: unknown
}> {
  const initial = await writePool.connect()
  const originalQuery = initial.query
  initial.release()
  let held: PoolClient | undefined
  try {
    const { queries: beforeRestore, result } = await runWithCapturedQueries(async () => {
      const restore = installCapture()
      try {
        const first = await checkoutPoolClient(writePool)
        held = first
        const wrapped = first.query
        await first.query('/* rawCaptureString */ SELECT $1::text AS value', ['string-value'])
        // This probe must exercise the native config overload. The analyzer cannot read its text field,
        // and passing the SQL as a string would repeat the preceding probe.
        await first.query({
          text: '/* rawCaptureConfig */ SELECT $1::integer AS value',
          values: [42],
        })
        await first.query('/* rawCaptureIgnored */ SELECT $1::text AS value', ['ignored'])
        first.release()
        held = undefined
        const second = await checkoutPoolClient(writePool)
        held = second
        let error: unknown
        try {
          await second.query('/* rawCaptureString */ SELECT $1::text AS value', ['reacquired'])
          if (callbackError) throw callbackError
        } catch (err) {
          error = err
        }
        return {
          error,
          second,
          reacquiredSameClient: initial === first && first === second,
          sameWrapperAfterReacquire: second.query === wrapped,
        }
      } finally {
        restore()
      }
    })
    const { second, ...checks } = result
    const restoredOriginalQuery = second.query === originalQuery
    const { queries: afterRestore } = await runWithCapturedQueries(() => queryAfterRestore(second))
    return { beforeRestore, afterRestore, ...checks, restoredOriginalQuery }
  } finally {
    held?.release()
  }
}

async function queryAfterRestore(client: PoolClient): Promise<void> {
  await client.query('/* rawCaptureString */ SELECT $1::text AS value', ['after-restore'])
}
