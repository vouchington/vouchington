import { resolve } from 'node:path'
import { format } from 'oxfmt'
import { stableStringify } from '@modules/utils/stable-stringify'
import {
  writeSchemaSnapshot as writeFromPostgres,
  type SchemaSnapshot,
} from '@vouchington/postgres/pg-schema-snapshot'

const __dirname = import.meta.dirname
const committedMarkdownRoot = resolve(
  __dirname,
  '../../../../docs/generated/postgresql/schema-snapshot',
)

function resolveSchemaSnapshotOutputRoots({
  root = __dirname,
  markdownRoot,
}: {
  root?: string
  markdownRoot?: string
}): { root: string; markdownRoot?: string } {
  const resolvedMarkdownRoot =
    markdownRoot ?? (root === __dirname ? committedMarkdownRoot : undefined)
  return {
    root,
    ...(resolvedMarkdownRoot === undefined ? {} : { markdownRoot: resolvedMarkdownRoot }),
  }
}

async function formatWithOxfmt(path: string, raw: string): Promise<string> {
  const result = await format(path, raw)
  if (result.errors.length > 0) {
    throw new Error(
      `oxfmt failed to format ${path}:\n${result.errors.map(err => err.message).join('\n')}`,
    )
  }
  return result.code
}

function rewriteStaleError(error: unknown): never {
  if (
    error instanceof Error &&
    error.message.startsWith('PostgreSQL schema snapshot is stale. Regenerate it and commit:')
  ) {
    throw new Error(
      error.message.replace(
        'PostgreSQL schema snapshot is stale. Regenerate it and commit:',
        'The PostgreSQL schema snapshot is stale. Regenerate it against a PostgreSQL 18 ' +
          "database (matching CI's digest-pinned pgvector/pgvector:pg18 image) by running " +
          '`pnpm run db:snapshot:update` and commit the result:',
      ),
      { cause: error },
    )
  }
  throw error
}

/** Publish a finite schema snapshot and its Markdown outputs. */
export async function publishSchemaSnapshot({
  snapshot,
  markdown,
  check = false,
  root,
  markdownRoot,
}: {
  snapshot: SchemaSnapshot
  markdown: Map<string, string>
  check?: boolean
  root?: string
  markdownRoot?: string
}): Promise<void> {
  const outputs = resolveSchemaSnapshotOutputRoots({ root, markdownRoot })
  await writeFromPostgres({
    snapshot,
    markdown,
    check,
    ...outputs,
    format: formatWithOxfmt,
    stringify: stableStringify,
  }).catch(rewriteStaleError)
}
