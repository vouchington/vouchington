import { beginTransaction } from '@data-stores/psql'
import { retirePostImagePlacements } from '../services/posts/image-placement-retire.mts'

/** Retires every image placement of a post and leaves its saved images, as post deletion does. */
export async function retireTestPostImagePlacements(postId: string): Promise<void> {
  await using query = await beginTransaction()
  await retirePostImagePlacements(postId, query)
  await query.commit()
}
