import { extractSqlTables, type SqlTable } from './monetary-migration-tables.mts'

export const MONETARY_MIGRATION_PREFIX = 'backend/data-stores/psql/migrations/'
const INTEGER_MONEY_SUFFIX = /_(?:minor_units|microunits)(?:_per_[a-z][a-z0-9_]*)?$/
const MONEY_NAME_TOKEN =
  /(?:^|_)(?:amount|balance|bonus|cost|credit_limit|fee|income|mrr|price|refund|revenue|valuation)(?:_|$)/
const DECIMAL_OR_FLOAT_SQL_TYPES = new Set([
  'decimal',
  'double precision',
  'float4',
  'float8',
  'money',
  'numeric',
  'pg_catalog.float4',
  'pg_catalog.float8',
  'pg_catalog.money',
  'pg_catalog.numeric',
  'real',
])
export async function checkMonetaryMigration(file: string, content: string): Promise<string[]> {
  const errors: string[] = []
  if (!file.startsWith(MONETARY_MIGRATION_PREFIX) || !file.endsWith('.sql')) return errors

  let tables: SqlTable[]
  try {
    tables = await extractSqlTables(content)
  } catch (err) {
    errors.push(
      `::error file=${file}::${file}: could not parse monetary migration: ${
        err instanceof Error ? err.message : String(err)
      }`,
    )
    return errors
  }

  for (const table of tables) {
    const currencyColumns = table.columns.filter(column => column.name.endsWith('currency_code'))
    for (const column of table.columns) {
      const qualifiedName = `${table.name}.${column.name}`
      const moneyMatch = INTEGER_MONEY_SUFFIX.exec(column.name)
      if (MONEY_NAME_TOKEN.test(column.name) && DECIMAL_OR_FLOAT_SQL_TYPES.has(column.type)) {
        errors.push(
          `::error file=${file}::${file}: ${qualifiedName} stores money as ${column.type}; use BIGINT integer units`,
        )
      }
      const fieldCurrencyName = moneyMatch
        ? `${column.name.slice(0, moneyMatch.index)}_currency_code`
        : null
      const hasCurrencyAssociation =
        currencyColumns.some(currency => currency.name === 'currency_code') ||
        (fieldCurrencyName !== null &&
          currencyColumns.some(currency => currency.name === fieldCurrencyName))
      if (moneyMatch && column.requiresCurrencyAssociation && !hasCurrencyAssociation) {
        errors.push(
          `::error file=${file}::${file}: ${qualifiedName} has no currency_code association on its record`,
        )
      }
    }
  }
  return errors
}
