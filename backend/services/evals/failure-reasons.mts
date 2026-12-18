// Never forward exception text, batch IDs or input snapshots to the browser.
export function failureReasons(rows: { error_kind: string | null; grader_detail: unknown }[]) {
  const reasons = new Set<string>()
  for (const { error_kind, grader_detail } of rows) {
    if (!error_kind) continue
    const detail = grader_detail as {
      code?: unknown
      status?: unknown
      diagnostic?: { errors?: { code?: unknown; type?: unknown; status?: unknown }[] }
    } | null
    const first = detail?.diagnostic?.errors?.[0]
    const status = first?.status ?? detail?.status
    const code = first?.code ?? first?.type ?? detail?.code
    const parts: string[] = [error_kind]
    if (typeof status === 'number' && Number.isInteger(status)) parts.push(`HTTP ${status}`)
    if (typeof code === 'string' && /^[A-Za-z0-9_.-]{1,96}$/.test(code)) parts.push(code)
    reasons.add(parts.join(' · '))
  }
  return [...reasons]
}
