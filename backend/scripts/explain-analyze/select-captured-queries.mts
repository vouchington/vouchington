import { extractQueryName } from '@voucha/test-helpers/explain-analyze'

export function selectCapturedQueries(
  label: string,
  allCaptured: readonly { text: string; values: readonly unknown[] }[],
  captureQueryName?: string | readonly string[],
) {
  const selectedNames = typeof captureQueryName === 'string' ? [captureQueryName] : captureQueryName
  const captured = selectedNames
    ? allCaptured.filter(query => selectedNames.includes(extractQueryName(query.text) ?? ''))
    : allCaptured
  console.log(
    `  Captured ${captured.length}${captureQueryName ? `/${allCaptured.length} ${selectedNames?.join(',') ?? ''} queries` : ' queries'}`,
  )
  if (captured.length === 0) throw new Error(`${label} captured no queries`)
  return captured
}
