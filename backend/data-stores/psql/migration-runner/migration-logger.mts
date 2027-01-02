import { format } from 'node:util'
import { logger } from '@ts-shared/utils/logger'

/** The migration runner prints printf-style console lines; each one becomes one record. */
export const migrationLogger: Pick<Console, 'error' | 'log'> = {
  log: (...args: unknown[]) => logger.info('Database migration output', fieldsFor(args)),
  error: (...args: unknown[]) => logger.error('Database migration error', fieldsFor(args)),
}

// A lone Error goes in `err`, which keeps its stack and drops database `detail` values.
function fieldsFor(args: unknown[]) {
  const [first] = args
  return args.length === 1 && first instanceof Error ? { err: first } : { detail: format(...args) }
}
