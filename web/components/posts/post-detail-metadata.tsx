import { UserAccountBadge } from '@/components/shared/user-account-badge'
import { TimeAgo } from '@/components/shared/time-ago'
import { UserAvatar } from '@/components/shared/user-avatar'
import { UserLink } from '@/components/users/user-link'
import type { PublicUser } from '@/types/user'

export function PostDetailMetadata({
  author,
  createdAt,
  bylineLabel,
  separatorLabel,
}: {
  author?: Pick<
    PublicUser,
    | 'id'
    | 'username'
    | 'display_account'
    | 'profile_image_id'
    | 'profile_image_placement'
    | 'account_type'
  > | null
  createdAt: string
  bylineLabel: string
  separatorLabel: string
}) {
  const byline = (
    <span
      className='wrap-anywhere'
      data-pw='post-detail-byline'
    >
      {bylineLabel}
    </span>
  )
  return (
    <div className='flex items-center gap-2 text-sm text-muted-foreground'>
      {author ? (
        <UserLink
          user={author}
          className='flex items-center gap-1.5 hover:opacity-80'
          data-pw='post-detail-byline-link'
        >
          <UserAvatar
            profileImagePlacement={author.profile_image_placement}
            username={author.display_account?.name || author.username}
            size='sm'
          />
          {byline}
        </UserLink>
      ) : (
        byline
      )}
      <UserAccountBadge accountType={author?.account_type} />
      <span>{separatorLabel}</span>
      {/* Keep the byline width stable when the UTC date becomes relative time. */}
      <span className='w-28 max-w-[40%] shrink-0 truncate'>
        <TimeAgo date={createdAt} />
      </span>
    </div>
  )
}
