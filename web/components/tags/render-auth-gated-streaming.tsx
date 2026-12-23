import { Suspense, type ReactNode } from 'react'
import { ErrorBoundary } from '@/components/ui/error-boundary'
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

const DEFAULT_ERROR_FALLBACK = <div className='text-sm text-destructive'>Error loading tags</div>
const DEFAULT_LOADING_FALLBACK = <div className='text-sm text-muted-foreground'>Loading...</div>

export async function renderAuthGatedStreaming<T>({
  isAuthenticated,
  dataPromise,
  renderLoggedOut,
  renderStreaming,
  errorFallback = DEFAULT_ERROR_FALLBACK,
  loadingFallback = DEFAULT_LOADING_FALLBACK,
  suspense = 'local',
  optional = false,
}: RenderAuthGatedStreamingOptions<T>): Promise<ReactNode> {
  if (!isAuthenticated) {
    if (!optional) return renderLoggedOut(await dataPromise)
    const data = await readOptionalSection(dataPromise, 'optional-section')
    return data === null ? null : renderLoggedOut(data)
  }

  return (
    <ErrorBoundary fallback={errorFallback}>
      {suspense === 'parent' ? (
        renderStreaming
      ) : (
        <Suspense fallback={loadingFallback}>{renderStreaming}</Suspense>
      )}
    </ErrorBoundary>
  )
}
