import { type PoolClient, writePool } from '@data-stores/psql'
import { checkoutPoolClient } from '@data-stores/psql/checkout-pool-client'
import {
  clearCapturedQueries,
  disableQueryCapture,
  enableQueryCapture,
  getCapturedQueries,
} from './explain-analyze.mts'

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
  clearCapturedQueries()
  enableQueryCapture()
  const restore = installCapture()
  const first = await checkoutPoolClient(writePool)
  const wrapped = first.query
  let second = first
  let error: unknown
  try {
    await first.query('/* rawCaptureString */ SELECT $1::text AS value', ['string-value'])
    await first.query({ text: '/* rawCaptureConfig */ SELECT $1::integer AS value', values: [42] })
    await first.query('/* rawCaptureIgnored */ SELECT $1::text AS value', ['ignored'])
    first.release()
    const reacquired = await checkoutPoolClient(writePool)
    second = reacquired
    await reacquired.query('/* rawCaptureString */ SELECT $1::text AS value', ['reacquired'])
    if (callbackError) throw callbackError
  } catch (err) {
    error = err
  }
  const beforeRestore = getCapturedQueries().slice()
  const reacquiredSameClient = initial === first && first === second
  const sameWrapperAfterReacquire = second.query === wrapped
  restore()
  const restoredOriginalQuery = second.query === originalQuery
  try {
    await queryAfterRestore(second)
    return {
      beforeRestore,
      afterRestore: getCapturedQueries(),
      reacquiredSameClient,
      sameWrapperAfterReacquire,
      restoredOriginalQuery,
      error,
    }
  } finally {
    second.release()
    disableQueryCapture()
  }
}

async function queryAfterRestore(client: PoolClient): Promise<void> {
  await client.query('/* rawCaptureString */ SELECT $1::text AS value', ['after-restore'])
}
