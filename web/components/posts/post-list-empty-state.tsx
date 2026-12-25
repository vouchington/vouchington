import Link from 'next/link'
import type { MessageKey, Translator } from '@ts-shared/ui-messages'
import { EmptyState } from '@/components/shared/empty-state'
import { Button } from '@/components/ui/button'
import { buildLoginHref } from '@/lib/auth/login-url'
import type { PostRouteConfig } from '@/lib/route-configs'

interface CreatableTexts {
  href: string
  empty: MessageKey
  beFirst: MessageKey
  signInToShare: MessageKey
  create: MessageKey
}

const creatable: Partial<Record<string, CreatableTexts>> = {
  reviews: {
    href: '/reviews/create',
    empty: 'shared.emptyPosts.noReviews',
    beFirst: 'shared.emptyPosts.firstReview',
    signInToShare: 'shared.emptyPosts.signInReview',
    create: 'shared.emptyPosts.createReview',
  },
  discussions: {
    href: '/discussions/create',
    empty: 'shared.emptyPosts.noDiscussions',
    beFirst: 'shared.emptyPosts.firstDiscussion',
    signInToShare: 'shared.emptyPosts.signInDiscussion',
    create: 'shared.emptyPosts.createDiscussion',
  },
  experiences: {
    href: '/experiences/create',
    empty: 'shared.emptyPosts.noExperiences',
    beFirst: 'shared.emptyPosts.firstExperience',
    signInToShare: 'shared.emptyPosts.signInExperience',
    create: 'shared.emptyPosts.createExperience',
  },
}

export function PostListEmptyState({
  config,
  isAuthenticated,
  hasSearch,
  createHref,
  t,
}: {
  config: PostRouteConfig
  isAuthenticated: boolean
  hasSearch: boolean
  createHref?: string
  t: Translator
}) {
  if (hasSearch) {
    return (
      <EmptyState
        title={t('extracted.webSearch.webSearchListClient.noResultsFound_7d7e3605')}
        description={t('extracted.posts.postList.tryAdjustingYourSearchOrFilters_54f7b4c2')}
        icon='search'
      />
    )
  }

  const texts = creatable[config.pluralPath]
  if (!texts) {
    return (
      <EmptyState
        title={t('extracted.posts.postList.noPostsFound_3d0c20ef')}
        description={t('extracted.posts.postList.tryAdjustingYourSearchOrFilters_54f7b4c2')}
      />
    )
  }

  return (
    <EmptyState
      title={t(texts.empty)}
      description={t(isAuthenticated ? texts.beFirst : texts.signInToShare)}
      icon='pen-line'
    >
      {isAuthenticated ? (
        <Button
          asChild
          size='sm'
        >
          <Link
            data-pw='post-list-page-create'
            href={createHref ?? texts.href}
            prefetch={false}
          >
            {t(texts.create)}
          </Link>
        </Button>
      ) : (
        <Button
          asChild
          size='sm'
          variant='outline'
        >
          <Link
            data-pw='post-list-page-sign-in'
            href={createHref ? buildLoginHref({ next: createHref }) : '/login'}
            prefetch={false}
          >
            {t('extracted.comments.commentSignInPrompt.signIn_bfd402b2')}
          </Link>
        </Button>
      )}
    </EmptyState>
  )
}
