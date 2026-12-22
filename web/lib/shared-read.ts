import 'server-only'

/** How long one web server process reuses a viewer-independent config read. */
export const SHARED_READ_TTL_MS = 10_000

const clears = new Set<() => void>()

/**
 * Shares one in-flight or successful read across every render in this process for
 * `SHARED_READ_TTL_MS`, counted from when the read started. Expiry is checked on read, so there is
 * no timer. The count includes the time in flight, so a hung request is only joined that long.
 * A rejected read is dropped, and the next render reads again.
 *
 * Only for responses that do not depend on the viewer: `load` runs in the first caller's request.
 */
export function createSharedRead<T>(load: () => Promise<T>): () => Promise<T> {
  let entry: { value: Promise<T>; expiresAt: number } | undefined
  clears.add(() => {
    entry = undefined
  })

  return () => {
    if (entry && Date.now() < entry.expiresAt) return entry.value
    const expiresAt = Date.now() + SHARED_READ_TTL_MS
    const value = load().catch((err: unknown) => {
      if (entry?.value === value) entry = undefined
      throw err
    })
    entry = { value, expiresAt }
    return value
  }
}

/** Empties every shared read, so a test in the same process reads fresh values. */
export function clearSharedReads(): void {
  for (const clear of clears) clear()
}
