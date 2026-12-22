export function isMigrationSqlFile(file: string): boolean {
  return file.startsWith('backend/data-stores/psql/migrations/') && file.endsWith('.sql')
}
