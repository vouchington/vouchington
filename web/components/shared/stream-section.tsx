import { unstable_rethrow } from 'next/navigation'
import type { User } from '@/types/user'
import { RequestSection } from './request-section'
import * as Sentry from '@sentry/nextjs'
import type { ReactNode } from 'react'
import type { Translator } from '@ts-shared/ui-messages'
import { renderAuthGatedStreaming } from '@/components/tags/render-auth-gated-streaming'
import { TopicRowsSkeleton } from '@/components/topics/topic-section-skeletons'

export function observeSectionRequest<T>(
  request: Promise<T>,
  context: string,
  viewer?: Promise<User | null>,
) {
  // A sibling access check can terminate the render before the section runs.
  void request.catch(async (err: unknown) => {
    // Before auth resolves, handle early rejections without double-reporting
    // errors that will propagate through the signed-out route.
    if (viewer && !(await viewer.catch(() => null))) return
    // Only the rendering section should propagate Next's routing signals.
    try {
      unstable_rethrow(err)
    } catch {
      return
    }
    Sentry.captureException(err, { tags: { context } })
  })
}

export function sectionError(t: Translator) {
  return (
    <div
      role='alert'
      className='text-sm text-destructive'
    >
      {t('extracted.app.error.somethingWentWrong_ab827e3f')}
    </div>
  )
}

export function renderStreamedSection<T>(
  isAuthenticated: boolean,
  request: Promise<T>,
  t: Translator,
  render: (data: T) => ReactNode,
  loadingFallback: ReactNode = <TopicRowsSkeleton />,
) {
  const error = sectionError(t)
  return renderAuthGatedStreaming({
    isAuthenticated,
    dataPromise: request,
    renderLoggedOut: render,
    renderStreaming: (
      <RequestSection
        request={request}
        render={render}
        error={error}
      />
    ),
    loadingFallback,
    errorFallback: error,
  })
}
