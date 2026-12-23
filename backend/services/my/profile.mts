import { read, write } from '@data-stores/psql'
import assert from 'http-assert'
import sql from 'sql-template-strings'
import { enqueueOnUserUpdated } from '@queues/entity-listeners/enqueues'
import { invalidate } from '@services/entity-cache/invalidate'
import { assertNoBlockedDomains } from '@services/domain-blacklist-check'

type UserProfile = {
  id: string
  markdown: string
}

export async function getProfile(userId: string): Promise<UserProfile | null> {
  const { rows } = await read<UserProfile>(
    sql`/* getProfile */ SELECT id, markdown FROM users WHERE id = ${userId} AND deleted_at IS NULL LIMIT 1`,
  )
  return rows[0] ?? null
}

const MAX_MARKDOWN_LENGTH = 10_000

export async function updateProfileMarkdown(
  userId: string,
  markdown: string,
): Promise<UserProfile | null> {
  assert(
    markdown.length <= MAX_MARKDOWN_LENGTH,
    400,
    `Markdown must be at most ${MAX_MARKDOWN_LENGTH} characters`,
  )
  await assertNoBlockedDomains(markdown)
  const { rows } = await write<UserProfile>(
    sql`/* updateProfileMarkdown */ UPDATE users SET markdown = ${markdown} WHERE id = ${userId} AND deleted_at IS NULL RETURNING id, markdown`,
  )
  await invalidate.users(userId)
  void enqueueOnUserUpdated(userId)
  return rows[0] ?? null
}
