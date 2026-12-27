import { captureQuery } from '@data-stores/psql/query-capture'

export function captureQueryBeforeStop(): void {
  captureQuery('/* capturedBeforeStop */ SELECT $1', [1])
}

export function captureQueryAfterStop(): void {
  captureQuery('/* capturedAfterStop */ SELECT 2')
}

export function captureUncloneableValuesQuery(values: readonly unknown[]): void {
  captureQuery('/* cloneFailure */ SELECT $1', values)
}
