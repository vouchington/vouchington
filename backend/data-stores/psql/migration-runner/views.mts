import { getFilesFromFolder, readMigrationFile, splitSqlStatements } from '@vouchington/postgres'
import {
  buildDropViewsStatement,
  extractViewDeclarations,
  uniqueViewDeclarations,
  type RunViewsOptions,
} from '@vouchington/postgres/views'

type ViewSource = { name: string; sql: string }

export async function runViewSources(
  {
    folder,
    writer,
    withTransaction,
    forced,
    retryBlocked = true,
    logger = console,
  }: RunViewsOptions,
  generated: readonly ViewSource[],
): Promise<void> {
  const files = await Promise.all(
    getFilesFromFolder(folder, ['.sql']).map(async name => ({
      name,
      sql: await readMigrationFile(folder, name),
    })),
  )
  let pending = [...files, ...generated].toSorted((left, right) =>
    left.name.localeCompare(right.name),
  )

  if (forced) {
    const declarations = uniqueViewDeclarations(
      pending.flatMap(source => extractViewDeclarations(source.sql)),
    )
    const drop = buildDropViewsStatement(declarations)
    if (drop) {
      await writer(drop)
      logger.log('Forced view rebuild: dropped %d views before recreation', declarations.length)
    }
  }

  const inTransaction = withTransaction ?? (handler => handler(writer))
  while (pending.length > 0) {
    const blocked: ViewSource[] = []
    let lastError: unknown
    for (const source of pending) {
      try {
        // oxlint-disable-next-line no-await-in-loop -- each file can depend on views installed earlier in the pass
        await inTransaction(async query => {
          for (const statement of splitSqlStatements(source.sql)) {
            // no-mistakes-disable-next-line query-reached-per-item: each schema source can mix dependent views, indexes, and comments. The annotated executor prepares one statement at a time, so run them in source order.
            await query(`/* runViews */ ${statement}`) // oxlint-disable-line no-await-in-loop -- the next statement can depend on this one
          }
        })
        logger.log('View %s updated!', source.name)
      } catch (err) {
        blocked.push(source)
        lastError = err
        if (!retryBlocked) break
      }
    }
    if (blocked.length > 0 && (!retryBlocked || blocked.length === pending.length)) {
      const names = blocked.map(source => source.name).join(', ')
      logger.error('ERROR: view recreation made no progress; blocked views: %s', names)
      logger.error(lastError)
      const message =
        lastError instanceof Error
          ? `${lastError.message}\nBlocked views: ${names}`
          : `View recreation made no progress for: ${names}`
      throw new Error(message, { cause: lastError })
    }
    pending = blocked
  }
}
