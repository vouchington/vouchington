import { collectPlanNodes, type ExplainResult, processedRows } from '@vouchington/explain-plan'
import { stringFromUnknown } from '@ts-shared/utils/string-from-unknown'
import { baseRelationName, nodesOutsideSubplans } from '../plan-nodes.mts'

export function assertUsernamePrefixWalk(result: ExplainResult): void {
  const walk = nodesOutsideSubplans(result.plan)
  const scan = walk.find(node => node['Index Name'] === 'idx_users__public_username')
  const indexCond = stringFromUnknown(scan?.['Index Cond'] ?? '')
  if (
    !scan ||
    !indexCond.includes(' >= ') ||
    !indexCond.includes(' < ') ||
    (result.scenario_id === 'search-users-after' && !/ROW\(.+\bid\) > ROW\(/.test(indexCond)) ||
    walk.some(node => stringFromUnknown(node['Node Type']).includes('Sort'))
  ) {
    throw new Error(`${result.name} must walk the bounded username index in keyset order`)
  }

  const scanCap =
    result.scenario_id === 'search-users-missing'
      ? 0
      : result.scenario_id === 'search-users-selective'
        ? 1
        : 26
  // The public view reads the embedded user and extra profile fields by primary key.
  const hydration = collectPlanNodes(result.plan).filter(
    node => baseRelationName(node) === 'users' && node !== scan,
  )
  if (
    processedRows(scan) > scanCap ||
    hydration.some(node => node['Index Name'] !== 'users_pkey') ||
    hydration.reduce((total, node) => total + processedRows(node), 0) > 2 * scanCap
  ) {
    throw new Error(
      `${result.name} must read at most ${scanCap} usernames and ${2 * scanCap} keyed user rows`,
    )
  }
}
