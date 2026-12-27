import onError from '@modules/on-error'
import { createQueryCapture } from '@vouchington/postgres/query-telemetry'

// The pools, transactions, and tests must share this instance, or they would not see one capture.
export const {
  captureQuery,
  captureTransactionQuery,
  runWithCapturedQueries,
  runWithSingleQueryCapture,
  enable: enableQueryCapture,
  disable: disableQueryCapture,
  getQueries: getCapturedQueries,
  clear: clearCapturedQueries,
} = createQueryCapture({ reportError: onError })
