import { extractExecutedPostgresSql, sqlRelations } from 'no-mistakes'

import type { SharedContext } from 'vouchington-tooling/shared-context'
import {
  extractStaticSqlTemplateQuasis as extractSqlTemplateQuasis,
  sourceImportsAndComposesAny as importsAndComposes,
} from 'vouchington-tooling/post-publication-inventory'

import {
  POST_QUALIFIERS,
  POST_RELATION_OPTIONS,
  SQL_TEMPLATE_OPTIONS,
  UNREADABLE_REASONS,
  readerExecutors,
  readerSourceOptions,
} from './post-publication-reader-inventory-config.mts'

const PUBLIC_READER_SCOPES = [
  'backend/api/',
  'backend/md/',
  'backend/services/comments/',
  'backend/services/communities/list-items/',
  'backend/services/communities/publications/',
  'backend/services/experiences/',
  'backend/services/entity-relations/',
  'backend/services/my/landing-pages/',
  'backend/services/feeds/',
  'backend/services/posts/search/',
  'backend/services/posts/metrics.mts',
  'backend/services/posts/metrics-batch.mts',
  'backend/services/posts/public-rss-snapshots.mts',
  'backend/services/posts/anonymous-snapshot-query.mts',
  'backend/services/platform-stats/',
  'backend/services/stories/get-post-stories.mts',
  'backend/services/prioritized-referral-links/',
  'backend/services/rss-feed-items/',
  'backend/services/rss-xml/',
  'backend/services/search/',
  'backend/services/sitemaps/',
  'backend/services/topics/',
  'backend/services/users/metrics-batch-sql.mts',
]

/** Finds files in the public scopes whose SQL reads posts, or is a fragment that names them. */
export async function discoverPublicPostReaders(ctx: SharedContext): Promise<string[]> {
  const candidates = ctx.trackedFiles.filter(
    path =>
      path.endsWith('.mts') &&
      !path.includes('/__tests__/') &&
      !path.includes('.test.') &&
      PUBLIC_READER_SCOPES.some(prefix => path.startsWith(prefix)),
  )
  const [first, ...rest] = candidates
  if (!first) return []
  const { relations, qualifiers, unresolved } = await sqlRelations({
    root: ctx.repoRoot,
    files: [first, ...rest],
    ...POST_RELATION_OPTIONS,
  })
  const unreadable = unresolved.filter(({ reason }) => UNREADABLE_REASONS.has(reason))
  if (unreadable.length > 0) {
    throw new Error(
      `Could not read SQL in public post reader scopes:\n${unreadable
        .map(({ file, line, reason }) => `${file}:${line}: ${reason}`)
        .join('\n')}`,
    )
  }
  const readers = new Set<string>()
  for (const { file, access } of relations) {
    if (access !== 'write') readers.add(file)
  }
  // A fragment names posts only through its columns; the query it joins holds the FROM.
  for (const { file, qualifier } of qualifiers) {
    if (POST_QUALIFIERS.has(qualifier)) readers.add(file)
  }
  return candidates.filter(path => readers.has(path))
}

/** Extracts static SQL template quasis and reassembles local SQLStatement append chains. */
export function extractStaticSqlTemplateQuasis(content: string): string[] {
  return extractSqlTemplateQuasis(content, SQL_TEMPLATE_OPTIONS)
}

export function sourceImportsAndComposesAny(content: string, symbols: string[]): boolean {
  return importsAndComposes(content, symbols, readerSourceOptions(symbols))
}

/** Identify the one execution allowed to read the landing-page owner's private posts. */
export async function executedPublicReads(fileName: string, content: string) {
  const { statements: calls, sqlOutputs } = await extractExecutedPostgresSql({
    sources: [{ fileName, source: content }],
    importSpecifier: POST_RELATION_OPTIONS.importSpecifier,
    executorNames: readerExecutors,
    trustedSqlTags: POST_RELATION_OPTIONS.sqlTags,
    sqlOutputs: {},
  })
  // Only the owner variant of this one lookup may read an unfiltered post.
  const reviews = calls.filter(call => call.annotation === 'getReviewsByIds')
  const variants = sqlOutputs.filter(
    output => output.kind === 'executed' && reviews.some(call => call.sqlText === output.sqlText),
  )
  const owner = variants.find(output => output.condition?.value === false)
  const visible = variants.find(output => output.condition?.value === true)
  const hasOwnerBranch =
    fileName === 'backend/services/my/landing-pages/item-lookups.mts' &&
    reviews.length === 2 &&
    reviews[0]!.line === reviews[1]!.line &&
    variants.length === 2 &&
    owner?.condition?.parameter === 'publicOnly' &&
    visible?.condition?.parameter === 'publicOnly' &&
    owner.condition.declarationStart === visible.condition.declarationStart &&
    owner.start === visible.start &&
    owner.sqlText !== visible.sqlText
  const ownerCall = hasOwnerBranch
    ? reviews.find(call => call.sqlText === owner.sqlText)
    : undefined
  return { calls, ownerCall }
}
