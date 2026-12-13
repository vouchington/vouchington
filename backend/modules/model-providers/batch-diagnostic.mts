// Provider messages, parameters and response bodies can echo a frozen input.
type ErrorDetail = { type?: string; code?: string; line?: number; status?: number }
export type BatchDiagnostic = { batchId: string; customId: string; errors: ErrorDetail[] }

function identifier(value: unknown): string | undefined {
  return typeof value === 'string' && /^[A-Za-z0-9_.-]{1,96}$/.test(value) ? value : undefined
}

export function describeBatchError(value: unknown, status?: number): ErrorDetail {
  const error: ErrorDetail = {}
  if (status && Number.isInteger(status)) error.status = status
  if (value && typeof value === 'object') {
    const type = 'type' in value && identifier(value.type)
    if (type) error.type = type
    const details = 'details' in value && value.details
    const code =
      ('code' in value && identifier(value.code)) ||
      (details !== null &&
        typeof details === 'object' &&
        'error_code' in details &&
        identifier(details.error_code))
    if (code) error.code = code
    if ('line' in value && typeof value.line === 'number' && Number.isSafeInteger(value.line))
      error.line = value.line
  }
  if (!error.type && !error.code) error.type = 'provider_error'
  return error
}
