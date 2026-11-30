import { read } from '@data-stores/psql'
import { seedArticles } from '../../../backend/scripts/seed/articles.mts'
import { seedCopyright } from '../../../backend/scripts/seed/copyright.mts'

/**
 * Runs the post seeders `pnpm run db:seed` runs and lists what they created, as JSON for the seed
 * smoke test. Every such post is authored by the system user, so the list comes from the database
 * rather than from slugs written down here.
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
    WHERE author.username = 'system'`,
  )
  return JSON.stringify(rows)
}
