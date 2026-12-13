export type VertexBatchResultLine = {
  key?: string
  request?: unknown
  response?: Record<string, unknown>
  status?: unknown
  error?: unknown
  instance?: { key?: string }
}

export function isVertexBatchFailure(value: VertexBatchResultLine): boolean {
  if (!value || typeof value !== 'object') return false
  const status = value.error ?? value.status
  return typeof status === 'string'
    ? status.trim().length > 0
    : typeof status === 'object' &&
        status !== null &&
        (('code' in status && Number.isInteger(status.code) && Number(status.code) > 0) ||
          ('message' in status && typeof status.message === 'string' && status.message.length > 0))
}
