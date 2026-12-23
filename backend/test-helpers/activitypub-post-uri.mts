import { getSiteUrl } from '@modules/utils'

// The URI a remote server puts in a Like of a local post. Production only parses it.
export function getPostUri(postId: string): string {
  return getSiteUrl(`/ap/posts/${postId}`)
}
