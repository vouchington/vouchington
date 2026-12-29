import { readFileSync } from 'node:fs'
import {
  responseStatusCodesForContract,
  routeKeyForResponseContract,
  routeShape,
  type BackendResponseContract,
} from '../api-fixtures/response-contract-types.mts'
import type { ContractNode } from './response-contract-fields.mts'

export type DeclaredResponseContracts = ReadonlyMap<string, readonly ContractNode[]>

const STATE_KEY = '__vouchaDeclaredResponseContracts'
const globals = globalThis as typeof globalThis & { [STATE_KEY]?: DeclaredResponseContracts }

/** `METHOD:/path/:` for a route template, so parameter names do not matter. */
export function responseContractRouteKey(method: string, template: string): string {
  return `${method}:${routeShape(template)}`
}

/** Every checked-in success contract, all variants of a route together. Read once per process. */
export function declaredResponseContracts(): DeclaredResponseContracts {
  globals[STATE_KEY] ??= readDeclaredResponseContracts()
  return globals[STATE_KEY]
}

function readDeclaredResponseContracts(): DeclaredResponseContracts {
  const manifest = readRepositoryJson('api-fixtures/v1/manifest.json') as {
    backendResponseContracts: Record<string, BackendResponseContract>
  }
  const requests = readRepositoryJson('api-contracts/v1/request-contracts.json') as {
    responses: Record<string, unknown>
    adminResponses: Record<string, unknown>
    components: Record<string, unknown>
  }
  const contracts = new Map<string, ContractNode[]>()
  const add = (contractKey: string, node: ContractNode) => {
    const operation = routeKeyForResponseContract(contractKey)
    const separator = operation.indexOf(':')
    const key = responseContractRouteKey(
      operation.slice(0, separator),
      operation.slice(separator + 1),
    )
    contracts.set(key, [...(contracts.get(key) ?? []), node])
  }
  for (const [key, contract] of Object.entries(manifest.backendResponseContracts)) {
    // An error variant says nothing about what a successful reply holds.
    const statuses = responseStatusCodesForContract(contract)
    if (!statuses.some(status => status >= 200 && status < 300)) continue
    const { root, definitions } = contract.schema
    add(key, { format: 'manifest', schema: root, definitions })
  }
  for (const responses of [requests.responses, requests.adminResponses]) {
    for (const [key, schema] of Object.entries(responses)) {
      add(key, { format: 'json-schema', schema, definitions: requests.components })
    }
  }
  return contracts
}

function readRepositoryJson(path: string): unknown {
  return JSON.parse(readFileSync(new URL(`../../../${path}`, import.meta.url), 'utf8'))
}
