type Entry = {
  isolation: { owned: string } | { global: string }
} & ({ exempt: string } | { cold: number; warm: number; reason?: string })

export function validatedStatementRoutes(inventory: Record<string, Entry>) {
  for (const [route, entry] of Object.entries(inventory)) {
    const { isolation } = entry
    if (!isolation || Object.keys(isolation).length !== 1)
      throw new Error(`Missing or ambiguous isolation for ${route}`)
    const reason = 'owned' in isolation ? isolation.owned : isolation.global
    if (!reason?.trim()) throw new Error(`Missing isolation reason for ${route}`)
    if ('exempt' in entry) {
      if (!entry.exempt.trim()) throw new Error(`Missing exemption for ${route}`)
    } else if (
      !Number.isSafeInteger(entry.cold) ||
      !Number.isSafeInteger(entry.warm) ||
      entry.warm < 0 ||
      entry.warm > entry.cold
    )
      throw new Error(`Invalid cold/warm budget for ${route}`)
  }
  return Object.keys(inventory).toSorted()
}

export function statementCases(inventory: Record<string, Entry>) {
  return Object.entries(inventory).flatMap(([route, entry]) =>
    'exempt' in entry
      ? []
      : [{ route, budget: { cold: entry.cold, warm: entry.warm }, reason: entry.reason }],
  )
}

export function expectedGetStatus(route: string) {
  return route === 'GET /api/v1/email-unsubscribe' ? 302 : 200
}
