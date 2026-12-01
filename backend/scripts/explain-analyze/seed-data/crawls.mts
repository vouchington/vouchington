import { beginTransaction } from '@data-stores/psql'
import {
  contentHash,
  crawlSeedUuid,
  HOSTNAME_COUNT,
  postSeedTimestampMs,
  seedUuid,
  seedUuidAtTimestamp,
} from './common.mts'

export function seedCrawlMarkdown(id: string, urlIndex: number): string {
  return `Seed crawl ${id} content for url ${urlIndex}`
}

// Seeded crawls sit in the anchor day's month, but the anchor lags the run by up to a day, and
// scenarios that call production writers (createCrawl) mint ids from the real clock. Early in a
// month those land in a partition the seed never filled, where a one-row sequential scan wins and
// the gate reports a crawls scan (run 46538134840). Fill the month after the anchor's too. It
// depends only on the anchor, so the seed cache (keyed on the anchor date) stays correct. The rows
// share the last seeded URL: spread over every URL they would become each URL's newest crawl.
const MONTH_AFTER_ANCHOR_URL_INDEX = HOSTNAME_COUNT - 1

export function monthAfterAnchorStartMs(anchorMs: number): number {
  const anchor = new Date(anchorMs)
  return Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth() + 1, 1)
}

async function seedMonthAfterAnchorCrawls(count: number): Promise<void> {
  const monthStart = monthAfterAnchorStartMs(postSeedTimestampMs(0))
  const urlId = seedUuid(MONTH_AFTER_ANCHOR_URL_INDEX, '03')
  console.log(`Seeding ${count} crawls in the month after the anchor...`)
  await using transaction = await beginTransaction()
  const values: unknown[] = []
  const rows: string[] = []
  for (let idx = 0; idx < count; idx++) {
    const id = seedUuidAtTimestamp(monthStart + idx * 1000, idx)
    values.push(id, urlId, seedCrawlMarkdown(id, MONTH_AFTER_ANCHOR_URL_INDEX), 200)
    const base = values.length - 3
    rows.push(
      `($${base}, $${base + 1}, $${base + 2}, $${base + 3}, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
    )
  }
  await transaction(
    `/* seedMonthAfterAnchorCrawls */ INSERT INTO crawls (id, url_id, markdown, response_status_code, completed_at, embeddings_generated_at)
     VALUES ${rows.join(', ')} ON CONFLICT DO NOTHING`,
    values,
  )
  await transaction.commit()
}

export async function seedCrawls(count = 100): Promise<void> {
  console.log(`Seeding ${count} crawls...`)
  {
    await using transaction = await beginTransaction()
    for (let i = 0; i < count; i += 500) {
      const batch = Math.min(500, count - i)
      const values: unknown[] = []
      const rows: string[] = []
      for (let j = 0; j < batch; j++) {
        const idx = i + j
        const id = crawlSeedUuid(idx, '12')
        const urlId = seedUuid(idx % HOSTNAME_COUNT, '03')
        const markdown = seedCrawlMarkdown(id, idx % HOSTNAME_COUNT)
        values.push(id, urlId, markdown, 200)
        const base = values.length - 3
        rows.push(
          `($${base}, $${base + 1}, $${base + 2}, $${base + 3}, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
        )
      }
      await transaction(
        `/* seedExplainData */ INSERT INTO crawls (id, url_id, markdown, response_status_code, completed_at, embeddings_generated_at)
         VALUES ${rows.join(', ')} ON CONFLICT DO NOTHING`,
        values,
      )
    }

    await transaction.commit()
  }
  await seedMonthAfterAnchorCrawls(count)
}
export async function seedCrawlChunks(count = 300): Promise<void> {
  console.log(`Seeding ${count} crawl chunks...`)
  {
    await using transaction = await beginTransaction()
    for (let i = 0; i < count; i += 500) {
      const batch = Math.min(500, count - i)
      const values: unknown[] = []
      const rows: string[] = []
      for (let j = 0; j < batch; j++) {
        const idx = i + j
        const crawlId = crawlSeedUuid(Math.floor(idx / 3), '12')
        const orderIndex = idx % 3
        const markdown = `Seed chunk ${orderIndex} for crawl ${Math.floor(idx / 3)}`
        const hash = contentHash(`crawl-chunk-${idx}`)
        values.push(crawlId, orderIndex, markdown, hash)
        const base = values.length - 3
        rows.push(`($${base}, $${base + 1}, $${base + 2}, $${base + 3})`)
      }
      await transaction(
        `/* seedExplainData */ INSERT INTO crawl_chunks (crawl_id, order_index, markdown, bedrock_nova_multimodal_v1_content_sha256)
         VALUES ${rows.join(', ')} ON CONFLICT DO NOTHING`,
        values,
      )
    }

    await transaction.commit()
  }
}
export async function seedPostSlugs(count = 100): Promise<void> {
  console.log(`Seeding ${count} post slugs...`)
  {
    await using transaction = await beginTransaction()
    const values: unknown[] = []
    const rows: string[] = []
    for (let i = 0; i < count; i++) {
      const postId = seedUuid(i, '05')
      const slug = `seed-post-${i}`
      values.push(postId, slug)
      const base = values.length - 1
      rows.push(`($${base}, $${base + 1})`)
    }
    await transaction(
      `/* seedExplainData */ INSERT INTO post_slugs (post_id, slug) VALUES ${rows.join(', ')} ON CONFLICT DO NOTHING`,
      values,
    )

    await transaction.commit()
  }
}
