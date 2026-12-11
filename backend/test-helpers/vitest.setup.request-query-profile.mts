/* oxlint-disable vitest/require-top-level-describe -- registered as a Vitest setupFile; the
   afterEach hook must wrap every route test in the project, so it cannot be inside a describe. */
import { afterAll, afterEach, vi } from 'vitest'
import { assertNoRequestQueryProfileViolations } from './api/request-query-profile-violations.mts'
import { withMcpToolCallProfiles } from './api/mcp-tool-call-profile.mts'

// The transport accepts a callback per dispatched tool, so profiling can wrap the real call.
vi.mock(import('@vouchington/mcp-server/http'), async importOriginal => {
  const actual = await importOriginal()
  return {
    ...actual,
    handleStatelessMcpRequest: withMcpToolCallProfiles(actual.handleStatelessMcpRequest),
  }
})

// Fails the test whose request repeated a query annotation that is not in the committed baseline.
// A request made in a `beforeAll`, or finishing after its test, is reported by the next hook that
// drains the buffer, and the message still names the route and annotation.
afterEach(assertNoRequestQueryProfileViolations)
afterAll(assertNoRequestQueryProfileViolations)
