/* oxlint-disable vitest/require-top-level-describe -- registered as a Vitest setupFile; the
   afterEach hook must wrap every route test in the project, so it cannot be inside a describe. */
import { afterEach } from 'vitest'
import { takeResponseContractViolations } from './api/response-contract-enforcement.mts'

// Fails the test that received a successful reply with fields its response contract does not list,
// even when the test's own assertions passed.
afterEach(() => {
  const violations = takeResponseContractViolations()
  if (violations.length > 0) throw new Error(violations.join('\n'))
})
