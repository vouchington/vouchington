import { validateFixtureContracts as validateFixtureContractsFromTooling } from 'vouchington-tooling/api-fixtures'

import {
  responseStatusCodesForContract,
  routeShape,
  type BackendResponseContract,
} from './response-contract-types.mts'
import type { ResolvedApiFixtureCase } from './types.mts'

type FixtureContractValidationCase = Pick<
  ResolvedApiFixtureCase,
  'id' | 'method' | 'route' | 'status' | 'body' | 'backendResponseContractKey'
>

export function validateFixtureContracts(
  fixtureCases: readonly FixtureContractValidationCase[],
  contracts: Record<string, BackendResponseContract>,
): void {
  // Raw binary operations have no JSON fixture case.
  const jsonFixtureContracts = Object.fromEntries(
    Object.entries(contracts).filter(([, contract]) => {
      const root = contract.schema.root
      return root.type !== 'string' || root.format !== 'binary'
    }),
  )
  validateFixtureContractsFromTooling(fixtureCases, jsonFixtureContracts, {
    routeShape,
    statusCodesForContract: responseStatusCodesForContract,
  })
}
