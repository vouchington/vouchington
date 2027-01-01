import assert from 'http-assert'
import {
  codePointLength,
  LIST_DESCRIPTION_MAX_LENGTH,
  LIST_NAME_MAX_LENGTH,
} from '@ts-shared/utils/validation-core'
import { currentUserCanManageList } from './authorization.mts'
import type { ContentProvenance } from '@voucha/types/entities/content-provenance'
import { createList, getListForWrite, updateList } from './lists.mts'
import type { List, ListVisibility } from './types.mts'

declare const manageable: unique symbol

/** A list the caller owns and has not removed. Only `getManageableList` can produce one. */
export type ManageableList = List & { readonly [manageable]: true }

export type CreateOwnedListInput = {
  name: string
  description?: string | null
  visibility?: ListVisibility
}

export type UpdateOwnedListInput = {
  name?: string
  description?: string | null
  visibility?: ListVisibility
}

/**
 * The list a write targets, once its owner is the caller. A missing or removed list is 404 and
 * another user's list is 403, the same answers whichever surface asked.
 */
export async function getManageableList(
  currentUserId: string,
  listId: string,
): Promise<ManageableList> {
  const list = await getListForWrite(listId)
  assert(list, 404, 'List not found')
  assert(currentUserCanManageList(currentUserId, list), 403, 'Forbidden')
  return list as ManageableList
}

/** PostgreSQL and the MCP schema both count an emoji as one character, unlike `length`. */
export function assertValidListName(name: string): void {
  assert(name.length > 0, 422, 'name must be a non-empty string')
  assert(
    codePointLength(name) <= LIST_NAME_MAX_LENGTH,
    422,
    `name must be ${LIST_NAME_MAX_LENGTH} characters or less`,
  )
}

function assertValidListDescription(description: string | null | undefined): void {
  assert(
    codePointLength(description ?? '') <= LIST_DESCRIPTION_MAX_LENGTH,
    422,
    `description must be ${LIST_DESCRIPTION_MAX_LENGTH} characters or less`,
  )
}

/** Creates a list for its owner, defaulting to a private list with no description. */
export async function createOwnedList(
  currentUserId: string,
  provenance: ContentProvenance,
  input: CreateOwnedListInput,
  idempotencyKey: string | null = null,
) {
  assertValidListName(input.name)
  assertValidListDescription(input.description)
  return createList(currentUserId, provenance, {
    name: input.name,
    description: input.description ?? null,
    visibility: input.visibility ?? 'private',
    idempotencyKey,
  })
}

/** Updates only the fields the caller sent; an omitted description is left as it is. */
export async function updateOwnedList(
  currentUserId: string,
  list: ManageableList,
  input: UpdateOwnedListInput,
) {
  if (input.name !== undefined) assertValidListName(input.name)
  assertValidListDescription(input.description)
  return updateList(currentUserId, list.id, input)
}
