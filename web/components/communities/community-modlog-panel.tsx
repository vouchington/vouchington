'use client'

import { InfiniteScroll } from '@/components/shared/infinite-scroll'
import { usePaginatedList } from '@/hooks/use-paginated-list'
import { CommunityModlogPost } from './community-modlog-post'
import { useModlogReinstate } from './use-modlog-reinstate'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { fetchCommunityModlog } from '@/lib/api/client'
import type { Community, ModlogResponseBody, ModeratorActionView } from '@/types/api-responses'
import { moderatorActionLabel } from '@/components/moderation/moderation-transparency-labels'
import { useTranslations } from '@/lib/i18n/use-translations'

interface Props {
  community: Community
  initialData: ModlogResponseBody
}

export function CommunityModlogPanel({ community, initialData }: Props) {
  const t = useTranslations()
  const {
    pages,
    hasNextPage,
    endCursor,
    loadMore,
    loadingMore,
    fetchError,
    clearError,
    resetKey,
    refreshLoadedPages,
  } = usePaginatedList(
    initialData,
    `/api/v1/communities/${community.slug}/modlog`,
    {},
    {
      loadPage: cursor => fetchCommunityModlog(community.slug, cursor),
    },
  )
  const actions = uniqueActions(
    pages.flatMap(page =>
      page.results.flatMap(result => {
        const action = page.moderator_actions[result.id]
        return action ? [action] : []
      }),
    ),
  )
  const users = Object.assign({}, ...pages.map(page => page.users)) as ModlogResponseBody['users']
  const posts = Object.assign({}, ...pages.map(page => page.posts)) as ModlogResponseBody['posts']
  const automodRules = Object.assign(
    {},
    ...pages.map(page => page.automod_rules),
  ) as ModlogResponseBody['automod_rules']
  const { reinstating, reinstate } = useModlogReinstate(community.slug, () =>
    refreshLoadedPages(() => fetchCommunityModlog(community.slug)),
  )

  return (
    <Card>
      <CardHeader>
        <CardTitle data-pw='community-modlog-heading'>
          {t('extracted.communities.communityModlogPanel.moderatorActionLog_009b43cb')}
        </CardTitle>
        <CardDescription>
          {t(
            'extracted.communities.communityModlogPanel.auditHistoryOfModerationActionsIn_a0d24488',
          )}
        </CardDescription>
      </CardHeader>
      <CardContent className='space-y-3'>
        <InfiniteScroll
          hasNextPage={hasNextPage}
          endCursor={endCursor}
          onLoadMore={loadMore}
          loadingMore={loadingMore}
          fetchError={fetchError}
          clearError={clearError}
          resetKey={resetKey}
          itemCount={actions.length}
          emptyState={
            <p
              className='text-sm text-muted-foreground'
              data-pw='community-modlog-empty'
            >
              {t('extracted.communities.communityModlogPanel.noModerationActionsOnRecord_bbada885')}
            </p>
          }
        >
          {actions.map(action => {
            const actor = action.actor_user_id ? users[action.actor_user_id] : null
            const post = action.post_id ? posts[action.post_id] : undefined
            return (
              <div
                key={action.id}
                id={`modlog-action-${action.id}`}
                tabIndex={-1}
                className='rounded-md border p-3 text-sm'
                data-pw='community-modlog-row'
              >
                <div className='flex flex-wrap items-center gap-2'>
                  <span className='font-medium'>
                    {actor?.username
                      ? `@${actor.username}`
                      : action.actor_user_id
                        ? actor?.display_account?.name || t('moderation.modlog.unknownModerator')
                        : t('extracted.modlog.page.system_7a4d2e63')}
                  </span>
                  <span className='text-muted-foreground'>
                    {t('extracted.communities.communityModlogPanel.text_a137f17a')}
                  </span>
                  <span>{moderatorActionLabel(action.action_type, t)}</span>
                  {action.reason && (
                    <>
                      <span className='text-muted-foreground'>
                        {t('extracted.communities.communityModlogPanel.text_a137f17a')}
                      </span>
                      <span className='text-muted-foreground'>{action.reason}</span>
                    </>
                  )}
                  <span
                    className='ml-auto text-muted-foreground'
                    suppressHydrationWarning
                  >
                    {action.created_at.split('T')[0]}
                  </span>
                </div>
                {post && (
                  <CommunityModlogPost
                    post={post}
                    automodRule={automodRules[action.id]}
                    offersReinstate={
                      action.action_type === 'remove' || action.action_type === 'reject'
                    }
                    reinstating={reinstating}
                    onReinstate={sourceKey => {
                      // The button is disabled, then removed, so the row takes its focus first.
                      document.getElementById(`modlog-action-${action.id}`)?.focus()
                      void reinstate(sourceKey)
                    }}
                  />
                )}
              </div>
            )
          })}
        </InfiniteScroll>
      </CardContent>
    </Card>
  )
}

function uniqueActions(actions: ModeratorActionView[]): ModeratorActionView[] {
  return [...new Map(actions.map(action => [action.id, action])).values()]
}
