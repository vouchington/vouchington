import { read } from '@data-stores/psql'
import { seedArticles } from '../scripts/seed/articles.mts'
import { seedCopyright } from '../scripts/seed/copyright.mts'

/**
 * Runs the post seeders `pnpm run db:seed` runs and lists what they created, as JSON for the seed
 * smoke test. Copyright seed posts are authored by `system`, and articles are authored by the
 * seeded official administrator account, so the list comes from the database rather than from
 * slugs written down here.
 */
export async function seedDevSeedPosts(): Promise<string> {
  await seedArticles()
  await seedCopyright()
  const { rows } = await read<{ slug: string; post_type: string }>(
    `/* webIntegrationDevSeedPosts */
    SELECT slug.slug, post.post_type
    FROM users author
    JOIN posts post ON post.created_by_id = author.id AND post.deleted_at IS NULL
    JOIN post_slugs slug ON slug.post_id = post.id
    WHERE author.deleted_at IS NULL AND author.platform_account_kind IN ('system', 'official')`,
  )
  return JSON.stringify(rows)
}
