import { isUniqueViolation } from '@vouchington/postgres'
import {
  beginTransaction,
  registerPostCommitAction,
  withTransactionOptions,
  type QueryOptions,
} from '@data-stores/psql'
import { enqueueOnImageCreated } from '@queues/entity-listeners/enqueues'
import createHttpError from 'http-errors'
import { v7 as uuidv7 } from 'uuid'
import type { ContentProvenance } from '@voucha/types/entities/content-provenance'
import { validateCommunitySlug, generateCommunitySlug } from './slugs.mts'
import { normalizeContentLanguageTag } from '@ts-shared/languages/content-languages'
import type { CommunityWithOwner } from './get.mts'
import { validateCreateCommunityInput } from './create-validation.mts'
import { insertCommunity } from './create-insert.mts'
import type { CreateCommunityInput } from './create-types.mts'
export type { CreateCommunityInput } from './create-types.mts'

/**
 * Creates a community. With `queryOptions.query` it joins the caller's transaction, which then
 * owns the commit and everything that follows it; otherwise it runs and commits its own.
 */
export async function createCommunity(
  currentUserId: string,
  provenance: ContentProvenance,
  rawInput: CreateCommunityInput,
  queryOptions?: QueryOptions,
): Promise<CommunityWithOwner> {
  validateCreateCommunityInput(rawInput)
  const input = { ...rawInput, name: rawInput.name.trim() }

  const id = uuidv7()
  const slug = input.slug
    ? validateCommunitySlug(input.slug)
    : generateCommunitySlug(input.name, id)
  const defaultLanguage = normalizeContentLanguageTag(input.default_language ?? null)
  const insert = { id, slug, defaultLanguage, currentUserId, provenance, input }

  try {
    if (queryOptions?.query) {
      return await withTransactionOptions(queryOptions, async query => {
        const community = await insertCommunity(query, insert)
        enqueueCommunityImagesAfterCommit(community, query)
        return community
      })
    }
    await using query = await beginTransaction()
    const community = await insertCommunity(query, insert)
    await query.commit()
    enqueueCommunityImages(community)
    return community
  } catch (err) {
    if (isUniqueViolation(err)) {
      throw createHttpError(409, `Slug "${slug}" is already taken`)
    }
    throw err
  }
}

function enqueueCommunityImagesAfterCommit(
  community: CommunityWithOwner,
  query: NonNullable<QueryOptions['query']>,
): void {
  const imageIds = [
    ...new Set(
      [community.profile_image_id, community.banner_image_id].filter((id): id is string =>
        Boolean(id),
      ),
    ),
  ]
  if (imageIds.length === 0) return
  registerPostCommitAction(query, async () => {
    await Promise.all(imageIds.map(id => enqueueOnImageCreated(id)))
  })
}

function enqueueCommunityImages(community: CommunityWithOwner): void {
  const imageIds = [
    ...new Set(
      [community.profile_image_id, community.banner_image_id].filter((id): id is string =>
        Boolean(id),
      ),
    ),
  ]
  for (const id of imageIds) void enqueueOnImageCreated(id)
}

export { validateCreateCommunityInput } from './create-validation.mts'
