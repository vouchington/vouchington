/**
 * The logger for deployed services. Each record is one JSON line, which CloudWatch Logs Insights
 * parses into fields. In development and CI the message and fields print as Node values instead.
 *
 * Keep `message` fixed and put every varying value in a field. Give a line that an alarm or query
 * counts a stable snake_case `event` field. Fields are written as given, so pass no secrets or
 * personal data. An `Error` is written with its message and stack: report errors through
 * `@modules/on-error`, which redacts them first.
 */
export type LogFields = Readonly<Record<string, unknown>>
export type LogLevel = 'info' | 'warn' | 'error'

const HEADER_KEYS = new Set(['timestamp', 'level', 'message'])
const ERROR_KEYS = ['name', 'message', 'code', 'stack', 'cause'] as const
const MAX_DEPTH = 8

/** Readable output only when the environment says so: an unknown one gets JSON. */
export function useFullConsoleOutput(
  env: Readonly<Record<string, string | undefined>> = typeof process === 'undefined'
    ? {}
    : process.env,
): boolean {
  return env.NODE_ENV === 'development' || !!env.CI
}

/** Never throws, and the result holds no newline. */
export function formatLogLine(level: LogLevel, message: string, fields: LogFields = {}): string {
  const header = { timestamp: new Date().toISOString(), level, message }
  try {
    const entries = Object.entries(toJsonValue(fields, new Set()) as LogFields)
    return JSON.stringify({
      ...header,
      ...Object.fromEntries(entries.filter(([key]) => !HEADER_KEYS.has(key))),
    })
  } catch {
    return JSON.stringify({ ...header, log_error: 'unserializable fields' })
  }
}

export const logger = {
  info: (message: string, fields?: LogFields) => write('info', message, fields),
  warn: (message: string, fields?: LogFields) => write('warn', message, fields),
  error: (message: string, fields?: LogFields) => write('error', message, fields),
}

function write(level: LogLevel, message: string, fields: LogFields = {}): void {
  const method = level === 'info' ? 'log' : level
  try {
    if (!useFullConsoleOutput()) {
      console[method](formatLogLine(level, message, fields))
      return
    }
    const { err, ...rest } = fields
    console[method](
      message,
      ...(err === undefined ? [] : [err]),
      ...(Object.keys(rest).length > 0 ? [rest] : []),
    )
  } catch {
    // A log line must not fail the work it describes, and there is nowhere left to report this.
  }
}

function toJsonValue(value: unknown, ancestors: Set<object>): unknown {
  if (typeof value === 'bigint') return value.toString()
  if (typeof value !== 'object' || value === null) return value
  if (ancestors.has(value)) return '[Circular]'
  if (ancestors.size >= MAX_DEPTH) return '[Truncated]'
  ancestors.add(value)
  try {
    if (value instanceof Error) return readProperties(value, ERROR_KEYS, ancestors)
    const { toJSON } = value as { toJSON?: unknown }
    if (typeof toJSON === 'function') return toJsonValue(toJSON.call(value), ancestors)
    if (Array.isArray(value)) return value.map(item => toJsonValue(item, ancestors))
    return readProperties(value, Object.keys(value), ancestors)
  } finally {
    ancestors.delete(value)
  }
}

// One throwing getter loses its own field, not the record.
function readProperties(
  source: object,
  keys: readonly string[],
  ancestors: Set<object>,
): Record<string, unknown> {
  return Object.fromEntries(
    keys.map(key => {
      try {
        return [key, toJsonValue((source as Record<string, unknown>)[key], ancestors)]
      } catch {
        return [key, '[Unserializable]']
      }
    }),
  )
}
