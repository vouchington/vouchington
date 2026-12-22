import type { User } from '@/types/user'
import { TopicSection } from './topic-section'
import * as Sentry from '@sentry/nextjs'
import type { ReactNode } from 'react'
import type { Translator } from '@ts-shared/ui-messages'
import { renderAuthGatedStreaming } from '@/components/tags/render-auth-gated-streaming'
import { TopicRowsSkeleton } from './topic-section-skeletons'

export function streamsTopicLists(slug: string) {
  return slug === 'topic' || slug === 'card' || slug === 'source'
}

export function observeTopicRequest<T>(
  request: Promise<T>,
  context: string,
  viewer?: Promise<User | null>,
) {
  // A sibling access check can terminate the render before the section runs.
  void request.catch(async (err: unknown) => {
    // Before auth resolves, handle early rejections without double-reporting
    // errors that will propagate through the signed-out route.
    if (viewer && !(await viewer.catch(() => null))) return
    Sentry.captureException(err, { tags: { context } })
  })
}

export function topicSectionError(t: Translator) {
  return (
    <div
      role='alert'
      className='text-sm text-destructive'
    >
      {t('extracted.app.error.somethingWentWrong_ab827e3f')}
    </div>
  )
}

export function renderTopicList<T>(
  isAuthenticated: boolean,
  request: Promise<T>,
  t: Translator,
  render: (data: T) => ReactNode,
) {
  const error = topicSectionError(t)
  return renderAuthGatedStreaming({
    isAuthenticated,
    dataPromise: request,
    renderLoggedOut: render,
    renderStreaming: (
      <TopicSection
        request={request}
        render={render}
        error={error}
      />
    ),
    loadingFallback: <TopicRowsSkeleton />,
    errorFallback: error,
  })
}
