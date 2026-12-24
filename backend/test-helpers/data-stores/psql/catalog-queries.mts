import { readSchemaCatalog as readSchemaCatalogFromPostgres } from '@vouchington/postgres/pg-schema-snapshot'
import { beginTransaction } from '../../../data-stores/psql/transactions.mts'

/**
 * `pg_get_indexdef` and `pg_get_expr` print timestamptz constants in the session TimeZone, so the
 * catalog is read in one transaction pinned to UTC. Schema checks therefore see identical catalog text on any host.
 */
export async function readSchemaCatalog() {
  await using transaction = await beginTransaction()
  await transaction("/* readSchemaCatalog */ SET LOCAL TimeZone = 'UTC'")
  const catalog = await readSchemaCatalogFromPostgres(transaction)
  await transaction.commit()
  return catalog
}
