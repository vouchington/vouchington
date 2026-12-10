const SAFE_SQL_IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/

export function assertSafeSqlAlias(alias: string): void {
  if (!SAFE_SQL_IDENTIFIER.test(alias)) throw new Error(`Unsafe SQL alias: ${alias}`)
}
