import { beginTransaction } from '@data-stores/psql'
import { insertTestPostVote } from './post-votes.mts'

export async function commitConcurrentVote(postId: string, voterId: string) {
  await using vote = await beginTransaction()
  await vote("/* boundConcurrentPostWrite */ SET LOCAL lock_timeout = '500ms'")
  await insertTestPostVote(postId, voterId, '127.0.0.1', 1, undefined, vote)
  await vote.commit()
}

export async function attemptConcurrentEdit(postId: string) {
  await using edit = await beginTransaction()
  await edit("/* boundConcurrentPostWrite */ SET LOCAL lock_timeout = '200ms'")
  await edit(
    "/* attemptConcurrentEdit */ UPDATE posts SET title = 'Competing edit' WHERE id = $1",
    [postId],
  )
  await edit.commit()
}
