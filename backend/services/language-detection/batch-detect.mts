import { read } from '@data-stores/psql'
import { primarySourceSql } from '@modules/feed-query-builders/primary-source-sql'
import sql from 'sql-template-strings'
import { runBatch } from './batch-helpers.mts'
import { rssItemText } from '@modules/utils/rss-text-fields'

export async function detectPostLanguageBatch(ids: string[]): Promise<{ updated: number }> {
  const { rows } = await read<{
    id: string
    title: string | null
    markdown: string | null
    declared_language: string | null
    lingua_rs_input_sha256: Buffer | null
  }>(sql`/* detectPostLanguageBatch */
    SELECT id, title, markdown, declared_language, lingua_rs_input_sha256
    FROM posts
    WHERE id = ANY(${ids}::uuid[])
      AND deleted_at IS NULL
  `)
  return runBatch({
    table: 'posts',
    rows: rows.map(r => ({
      id: r.id,
      text: [r.title, r.markdown].filter(Boolean).join('\n\n'),
      declaredLanguage: r.declared_language,
      inputSha256: r.lingua_rs_input_sha256,
      title: r.title,
      markdown: r.markdown,
    })),
  })
}

/** `missingIds` are the ids the replica has no live row for. */
export async function detectRssFeedItemLanguageBatch(
  ids: string[],
): Promise<{ updated: number; missingIds: string[] }> {
  const { rows } = await read<{
    id: string
    data: Record<string, unknown>
    lingua_rs_input_sha256: Buffer | null
    declared_language: string | null
  }>(
    // The language of the feed the view ranks first, even while a deleted topic hides the item, so
    // that it is already right if the topic is restored.
    sql`/* detectRssFeedItemLanguageBatch */
    SELECT rfi.id,
           rfi.data,
           rfi.lingua_rs_input_sha256,
           (SELECT primary_source.declared_language FROM (`.append(primarySourceSql('rfi.id'))
      .append(sql`) primary_source) AS declared_language
    FROM rss_feed_items rfi
    WHERE rfi.id = ANY(${ids}::uuid[])
      AND rfi.deleted_at IS NULL
  `),
  )
  const { updated } = await runBatch({
    table: 'rss_feed_items',
    rows: rows.map(r => {
      const d = r.data
      const title = typeof d['title'] === 'string' ? d['title'] : ''
      const content = rssItemText(d)
      return {
        id: r.id,
        text: [title, content].filter(Boolean).join('\n\n'),
        declaredLanguage: r.declared_language,
        inputSha256: r.lingua_rs_input_sha256,
        data: r.data,
      }
    }),
  })
  const foundIds = new Set(rows.map(row => row.id))
  return { updated, missingIds: ids.filter(id => !foundIds.has(id)) }
}

export async function detectCrawlLanguageBatch(ids: string[]): Promise<{ updated: number }> {
  const { rows } = await read<{
    id: string
    title: string | null
    markdown: string
    language: string | null
    lingua_rs_input_sha256: Buffer | null
  }>(sql`/* detectCrawlLanguageBatch */
    SELECT id, title, markdown, language, lingua_rs_input_sha256
    FROM crawls
    WHERE id = ANY(${ids}::uuid[])
  `)
  return runBatch({
    table: 'crawls',
    rows: rows.map(r => ({
      id: r.id,
      text: [r.title, r.markdown].filter(Boolean).join('\n\n'),
      declaredLanguage: r.language,
      inputSha256: r.lingua_rs_input_sha256,
      title: r.title,
      markdown: r.markdown,
      language: r.language,
    })),
  })
}
