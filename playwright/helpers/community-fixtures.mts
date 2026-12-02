import { allowUnannotatedQuery } from '@vouchington/postgres'
import { write } from '../../backend/data-stores/psql/clients.mts'

export async function setTestCommunityMarkdown(
  communityId: string,
  markdown: string,
): Promise<void> {
  await write(allowUnannotatedQuery('UPDATE communities SET markdown = $1 WHERE id = $2'), [
    markdown,
    communityId,
  ])
}
