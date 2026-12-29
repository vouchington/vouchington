import { resolveRequestProfileRoute, type RouteMatcher } from '../request-query-profile-route.mts'
import {
  declaredResponseContracts,
  responseContractRouteKey,
  type DeclaredResponseContracts,
} from './declared-response-contracts.mts'
import { RESPONSE_CONTRACT_EXEMPTIONS } from './response-contract-exemptions.mts'
import { findUndeclaredFields } from './response-contract-fields.mts'

// A successful JSON reply holds only fields its route's declared response contract lists.
// `createRequest()` records every reply that does not, and
// `vitest.setup.response-contract-enforcement.mts` fails the running test with it. A route with no
// declared contract is not checked.

type RecordedRequest = { method: string; url: string }
type RecordedResponse = { status: number; body: unknown; headers: Record<string, unknown> }

const VIOLATIONS_KEY = '__vouchaResponseContractViolations'
const globals = globalThis as typeof globalThis & { [VIOLATIONS_KEY]?: string[] }

/** Drains violations recorded since the last call, so a test that provokes one can own it. */
export function takeResponseContractViolations(): string[] {
  const violations = globals[VIOLATIONS_KEY] ?? []
  globals[VIOLATIONS_KEY] = []
  return violations
}

export function recordResponseContractViolation(
  request: RecordedRequest,
  response: RecordedResponse,
  matcher: RouteMatcher,
  contracts?: DeclaredResponseContracts,
): void {
  if (response.status < 200 || response.status >= 300) return
  if (!/[/+]json\b/.test(String(response.headers['content-type']))) return
  const { pathname } = new URL(request.url)
  const identity = resolveRequestProfileRoute(matcher, `${request.method} ${pathname}`)
  const template = identity.slice(identity.indexOf(' ') + 1)
  const nodes = (contracts ?? declaredResponseContracts()).get(
    responseContractRouteKey(request.method, template),
  )
  if (!nodes) return
  const exempt = RESPONSE_CONTRACT_EXEMPTIONS[`${request.method}:${template}`] ?? {}
  const fields = findUndeclaredFields(nodes, response.body).filter(
    field => !Object.hasOwn(exempt, field),
  )
  if (fields.length === 0) return
  const violations = globals[VIOLATIONS_KEY] ?? []
  violations.push(
    `${request.method}:${template} (${response.status}) sent fields its response contract does not declare: ${fields.join(', ')}`,
  )
  globals[VIOLATIONS_KEY] = violations
}
