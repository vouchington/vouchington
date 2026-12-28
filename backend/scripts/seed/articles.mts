// Side-effect registration: articles with frontmatter topics perform vote-backed relation writes.
import '@backend/service-registrations'
import { isAdminUser } from '@services/users/authorization'
import { getPrivateUserByAny } from '@services/users/get'
import { syncLocalArticles } from '@services/articles'

export async function seedArticles(articlesDir?: string) {
  const user = await getPrivateUserByAny('jong', { readOnly: false })
  if (!user || !isAdminUser(user)) {
    throw new Error(
      'Seeded administrator user "jong" not found or missing administrator role — run db:migrate first',
    )
  }

  const result = await syncLocalArticles(user, articlesDir)
  if (result.summary.errored > 0) {
    const details = result.results
      .filter(item => item.action === 'error')
      .slice(0, 5)
      .map(item => `${item.file}: ${item.error ?? 'unknown error'}`)
      .join('; ')
    throw new Error(`Failed to seed ${result.summary.errored} article(s): ${details}`)
  }
  return result
}
