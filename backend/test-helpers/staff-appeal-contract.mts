import { findSchemaViolation } from '@vouchington/mcp-server/schema'
import { expect } from 'vitest'
import { adminRouteOutputSchema } from '../mcp/admin/output-schema.mts'
import { validateFixtureContracts } from './api-fixtures/fixture-contract-validation.mts'
import { backendResponseContracts } from './api-fixtures/response-contracts.mts'

/**
 * Check a real staff appeal response against both published contracts: request-contracts.json and
 * the fixture manifest.
 */
export function expectStaffAppealContract(
  method: 'GET' | 'PATCH' | 'POST',
  route: string,
  body: unknown,
): void {
  const schema = adminRouteOutputSchema({ method, path: route }, 'staff')
  expect(findSchemaViolation(schema, body)).toBeNull()
  const backendResponseContractKey = `${method}:${route}#staff`
  validateFixtureContracts(
    [
      {
        id: backendResponseContractKey,
        method,
        route: { routeTemplate: route },
        status: 200,
        body,
        backendResponseContractKey,
      },
    ],
    { [backendResponseContractKey]: backendResponseContracts[backendResponseContractKey]! },
  )
}
