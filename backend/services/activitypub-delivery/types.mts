import type { PostActivityType } from './post-publications.mts'

type Activity<Type extends string> = Type extends string
  ? {
      activityId: string
      activityType: Type
      sourceUserId: string
    }
  : never

/** Acknowledges one inbound Follow; the Accept's object embeds that Follow. */
type AcceptActivity = Activity<'Accept'> & { followActivityId: string; followActorUri: string }

/** `Leave` is the account's own Delete: the member opted out or deleted their account. */
export type BuildActivityInput =
  | AcceptActivity
  | (Activity<'Create' | 'Update'> & { note: PublishedNote })
  | (Activity<'Delete'> & { postId: string })
  | Activity<'Leave'>

/** One activity for one inbox. A post's text is read when it is sent. */
export type ActivityDelivery = { inboxUrl: string } & (
  | AcceptActivity
  | (Activity<PostActivityType> & { postId: string })
  | Activity<'Leave'>
)

/** What other servers show of a post. */
export type PublishedNote = {
  postId: string
  url: string
  title: string
  excerpt: string
  publishedAt: Date
  revisedAt: Date | null
}

export type OutboundActivityJson = Record<string, unknown>
