import { ORDINARY_SHARD_DOMAINS } from '../backend/scripts/explain-analyze/explain-shards.mts'
import { trackedFiles } from './tracked-files.mts'

const domainPrefix = 'backend/scripts/explain-analyze/run-ordered-scenarios-'

export function checkExplainDomainLayout(root: string): string[] {
  const scheduled = new Set<string>()
  for (const domain of Object.values(ORDINARY_SHARD_DOMAINS).flat()) {
    if (domain !== 'capacity-audit') scheduled.add(`${domainPrefix}${domain}.mts`)
  }
  const inventory = new Set(
    trackedFiles(root, ['backend/scripts/explain-analyze']).filter(
      path => path.startsWith(domainPrefix) && path.endsWith('.mts'),
    ),
  )
  return [
    ...[...inventory.difference(scheduled)].map(path => `${path} has no scheduled EXPLAIN domain`),
    ...[...scheduled.difference(inventory)].map(
      path => `${path} is missing its EXPLAIN domain file`,
    ),
  ]
}
