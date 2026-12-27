import { read } from '@data-stores/psql'
import { ReplicaRowMissingError } from '@modules/queue-errors/replica-row-missing'
import { primarySourceSql } from '@modules/feed-query-builders/primary-source-sql'
import sql from 'sql-template-strings'
import { normalizeContentLanguageTag } from '@ts-shared/languages/content-languages'
import { writeLanguageDetectionResults } from '../write-results.mts'
import { computeDetectionKey, runDetection } from '../detect.mts'
import { rssItemText } from '@modules/utils/rss-text-fields'

export async function detectRssFeedItemLanguage(itemId: string): Promise<void> {
  const { rows } = await read<{
    id: string
    data: Record<string, unknown>
    declared_language: string | null
    lingua_rs_input_sha256: Buffer | null
  }>(
    // The language of the feed the view ranks first, even while a deleted topic hides the item, so
    // that it is already right if the topic is restored.
    sql`/* detectRssFeedItemLanguage */
    SELECT
      rfi.id,
      rfi.data,
      primary_source.declared_language,
      rfi.lingua_rs_input_sha256
    FROM rss_feed_items rfi
    CROSS JOIN LATERAL (`.append(primarySourceSql('rfi.id')).append(sql`
    ) primary_source
    WHERE rfi.id = ${itemId}
      AND rfi.deleted_at IS NULL
    LIMIT 1
  `),
  )

  let item = rows[0]

  // Fallback: load item without feed join if no feed assignment exists yet
  if (!item) {
    const { rows: fallbackRows } = await read<{
      id: string
      data: Record<string, unknown>
      declared_language: null
      lingua_rs_input_sha256: Buffer | null
    }>(sql`/* detectRssFeedItemLanguage:fallback */
      SELECT id, data, NULL::text AS declared_language, lingua_rs_input_sha256
      FROM rss_feed_items
      WHERE id = ${itemId}
        AND deleted_at IS NULL
      LIMIT 1
    `)
    item = fallbackRows[0]
  }

  if (!item) throw new ReplicaRowMissingError('rss_feed_item', itemId)

  const data = item.data
  const title = typeof data['title'] === 'string' ? data['title'] : ''
  const content = rssItemText(data)

  const text = [title, content].filter(Boolean).join('\n\n')
  // Include feed declared_language in key so changing it triggers re-detection
  const declaredLanguage = normalizeContentLanguageTag(item.declared_language)
  const detectionKey = computeDetectionKey(text, declaredLanguage)
  if (item.lingua_rs_input_sha256?.equals(detectionKey)) return

  const output = await runDetection(text, declaredLanguage)

  await writeLanguageDetectionResults({
    table: 'rss_feed_items',
    rows: [
      {
        id: itemId,
        detectedLanguage: output.linguaRsDetectedLanguage,
        contentSha256: output.contentSha256,
        inputSha256: detectionKey,
        resultsJson: JSON.stringify(output.results),
        data: item.data,
      },
    ],
  })
}
