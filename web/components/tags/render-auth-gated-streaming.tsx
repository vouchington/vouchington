import { Suspense, type ReactNode } from 'react'
import { ErrorBoundary } from '@/components/ui/error-boundary'
import { getTranslations } from '@/lib/i18n/get-translations'
import { readOptionalSection } from '@/components/shared/read-optional-section'

interface RenderAuthGatedStreamingOptions<T> {
  isAuthenticated: boolean
  dataPromise: Promise<T>
  renderLoggedOut: (data: T) => ReactNode
  renderStreaming: ReactNode
  errorFallback?: ReactNode
  loadingFallback?: ReactNode
  /** Defer to an enclosing SequentialSuspense so later sections cannot paint first. */
  suspense?: 'local' | 'parent'
  /** A sidebar section: without a session, a failed read leaves it out instead of failing the page. */
  optional?: boolean
}

export async function renderAuthGatedStreaming<T>({
  isAuthenticated,
  dataPromise,
  renderLoggedOut,
  renderStreaming,
  errorFallback,
  loadingFallback,
  suspense = 'local',
  optional = false,
}: RenderAuthGatedStreamingOptions<T>): Promise<ReactNode> {
  if (!isAuthenticated) {
    if (!optional) return renderLoggedOut(await dataPromise)
    const data = await readOptionalSection(dataPromise, 'optional-section')
    return data === null ? null : renderLoggedOut(data)
  }

  const t = await getTranslations()
  return (
    <ErrorBoundary
      fallback={
        errorFallback === undefined ? (
          <div className='text-sm text-destructive'>{t('shared.section.loadFailed')}</div>
        ) : (
          errorFallback
        )
      }
    >
      {suspense === 'parent' ? (
        renderStreaming
      ) : (
        <Suspense
          fallback={
            loadingFallback === undefined ? (
              <div className='text-sm text-muted-foreground'>
                {t('extracted.feed.manageCategoriesMenuItem.loading_47d2a515')}
              </div>
            ) : (
              loadingFallback
            )
          }
        >
          {renderStreaming}
        </Suspense>
      )}
    </ErrorBoundary>
  )
}
