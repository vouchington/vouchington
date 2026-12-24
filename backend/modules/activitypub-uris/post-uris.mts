import { getSiteOrigin } from '@modules/utils'

/** The permanent object id of a published post. Servers key their copy by it; it is not served. */
export function getPostUri(postId: string): string {
  return `${getSiteOrigin()}/ap/posts/${postId}`
}
