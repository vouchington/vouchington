import type { AnalyticsRecordDifferences, AnalyticsTableDefinition } from './table-columns.mts'
import { API_TABLE_DEFINITIONS } from './table-definitions-api.mts'
import { PG_TABLE_DEFINITIONS } from './table-definitions-pg.mts'
import { SERVICE_TABLE_DEFINITIONS } from './table-definitions-services.mts'
import { WEB_TABLE_DEFINITIONS } from './table-definitions-web.mts'
import type { AnalyticsTableName, AnalyticsTableRegistry } from './tables.mts'

const definitions = {
  ...WEB_TABLE_DEFINITIONS,
  ...SERVICE_TABLE_DEFINITIONS,
  ...API_TABLE_DEFINITIONS,
  ...PG_TABLE_DEFINITIONS,
}

type Differences<T extends AnalyticsTableName> = AnalyticsRecordDifferences<
  AnalyticsTableRegistry[T],
  (typeof definitions)[T]['columns']
>

type KnownDifferences<T extends AnalyticsTableName> = (typeof definitions)[T] extends {
  knownDifferences: readonly (infer D extends string)[]
}
  ? D
  : never

/**
 * Differences a definition does not list, and listed ones that no longer exist. When this is not
 * `never`, tsc reports each entry as a property missing from `definitions` below.
 */
type Mismatches = {
  [T in AnalyticsTableName]:
    | `${T}: unlisted ${Exclude<Differences<T>, KnownDifferences<T>>}`
    | `${T}: stale ${Exclude<KnownDifferences<T>, Differences<T>>}`
}[AnalyticsTableName]

/** The Iceberg columns of every analytics table, checked against its record type. */
export const ANALYTICS_TABLE_DEFINITIONS: Record<AnalyticsTableName, AnalyticsTableDefinition> =
  definitions satisfies typeof definitions & Record<Mismatches, never>
