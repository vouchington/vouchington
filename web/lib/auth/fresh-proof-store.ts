'use client'

/**
 * Holds the one unused fresh-authentication proof the server still honors. Memory only: it is
 * never written to browser storage, and it is dropped once any request that carried it has been
 * answered as used, or the server-reported lifetime has passed. A failure before a request is sent (a
 * cancelled browser prompt, say) leaves it in place.
 */

const PROOF_ERROR_CODE = 'MFA_REAUTH_REQUIRED'
const BLUESKY_LINK_PATH = '/api/v1/auth/bluesky/link'

export type FreshProofStore = {
  /** The unused, unexpired proof not currently riding a request, else null. */
  take(): string | null
  remember(token: string, ttlSeconds: number): void
  clear(): void
  /** Wraps a fetch so a request carrying the held proof retires it once the server answers. */
  observe(base: typeof fetch): typeof fetch
}

export function createFreshProofStore(now: () => number = Date.now): FreshProofStore {
  let held: { token: string; expiresAt: number; inFlight: boolean } | null = null

  function current() {
    if (held && now() >= held.expiresAt) held = null
    return held
  }

  return {
    take() {
      const proof = current()
      return proof && !proof.inFlight ? proof.token : null
    },
    remember(token, ttlSeconds) {
      held = { token, expiresAt: now() + ttlSeconds * 1000, inFlight: false }
    },
    clear() {
      held = null
    },
    observe(base) {
      return async (input, init) => {
        const proof = current()
        if (!proof || typeof init?.body !== 'string' || !init.body.includes(proof.token)) {
          return base(input, init)
        }
        if (proof.inFlight) {
          throw new Error('A confirmation can authorize only one change at a time')
        }
        proof.inFlight = true
        let response: Response
        try {
          response = await base(input, init)
        } catch (err) {
          // Whether the server saw the request is unknown, so the proof cannot be trusted again.
          if (held === proof) held = null
          throw err
        }
        if (held === proof) {
          if (
            response.ok ||
            spendsProofBeforeFailing(input, init) ||
            (await isProofError(response))
          ) {
            held = null
          } else {
            // The server rolled the change back and left the proof unused.
            proof.inFlight = false
          }
        }
        return response
      }
    },
  }
}

/** Starting a Bluesky link spends the proof before it resolves the handle, so a failure cannot reuse it. */
function spendsProofBeforeFailing(input: Parameters<typeof fetch>[0], init?: RequestInit): boolean {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.pathname : input.url
  return init?.method === 'POST' && new URL(url, 'http://localhost').pathname === BLUESKY_LINK_PATH
}

async function isProofError(response: Response): Promise<boolean> {
  try {
    const body = (await response.clone().json()) as { code?: unknown }
    return body.code === PROOF_ERROR_CODE
  } catch {
    return false
  }
}

let activeStore: FreshProofStore | null = null

export function setActiveFreshProofStore(store: FreshProofStore | null) {
  activeStore = store
}

/** A fetch that reports requests carrying the page's held proof to that page's store. */
export function observeFreshProofFetch(base: typeof fetch): typeof fetch {
  return (input, init) => (activeStore ? activeStore.observe(base)(input, init) : base(input, init))
}
