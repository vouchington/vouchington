import { ProfilePostsVisibility } from './profile-posts-visibility'
import { observeSectionRequest, renderStreamedSection } from '@/components/shared/stream-section'
import { getTranslations } from '@/lib/i18n/get-translations'
import { getPosts } from '@/lib/api/server'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { PostList } from '@/components/posts/post-list'
import { FILTER_CONTROL_HEIGHT } from '@/components/shared/filter-control-height'
import { PostTimeRangeSelect } from '@/components/posts/post-time-range-select'
import { canCurrentUserSeeDownvotes } from '@/lib/permissions/can-see-downvotes'
import { postTimeRangeParams } from '@/lib/posts/time-range'

interface UserPostsPageProps {
  idOrUsername: string
  postTypes?: 'review' | 'discussion' | 'comment'
  /** The `time_range` search param of the route. */
  timeRange?: string | string[]
}

export async function renderUserPostsPage({
  idOrUsername,
  postTypes,
  timeRange,
}: UserPostsPageProps) {
  const queryParams = {
    creator: idOrUsername,
    post_types: postTypes ?? 'review,discussion,comment',
    ...postTimeRangeParams(timeRange),
    sort: 'new',
    limit: 25,
  }
  const request = getPosts({ searchParams: queryParams })
  const viewer = getCurrentUser()
  observeSectionRequest(request, 'profile-posts', viewer)
  const [currentUser, t] = await Promise.all([viewer, getTranslations()])
  const list = await renderStreamedSection(!!currentUser, request, t, data => (
    <ProfilePostsVisibility>
      <PostList
        impressions={{ list_kind: 'profile_posts' }}
        data={data}
        nextPageEndpoint='/api/v1/posts'
        nextPageParams={queryParams}
        hideDownCount={!canCurrentUserSeeDownvotes(currentUser)}
      />
    </ProfilePostsVisibility>
  ))

  return (
    <div className='space-y-4'>
      {/* The select can suspend independently while the first page is already visible. */}
      <div className={FILTER_CONTROL_HEIGHT}>
        <PostTimeRangeSelect />
      </div>
      {list}
    </div>
  )
}
