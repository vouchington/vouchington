import { configure } from '@testing-library/react'
import { createUserPathname } from '@/lib/links/entity-href'
import { createNavMock, navMockModule } from '@/test-helpers/next-navigation-mock'
import {
  createNextDynamicMock,
  createNextLinkMock,
} from '@/test-helpers/components/topics/next-link-dynamic-mocks'
import { vi } from 'vitest'

configure({ testIdAttribute: 'data-pw' })

vi.mock(
  import('next/navigation'),
  () => navMockModule as unknown as typeof import('next/navigation'),
)

const mockNav = createNavMock()
mockNav.setPathname('/news')
mockNav.setSearchParams('topics=travel')

vi.mock(import('next/dynamic'), () => createNextDynamicMock())

vi.mock(
  import('@/lib/auth/context'),
  () =>
    ({
      useAuth: () => ({ isAuthenticated: true }),
      useOptionalAuth: () => null,
    }) as unknown as typeof import('@/lib/auth/context'),
)

vi.mock(import('next/link'), () => createNextLinkMock())

vi.mock(import('next/image'), () => {
  const Img = 'img' as const

  return {
    default: ({
      src,
      alt,
      width,
      height,
      className,
    }: {
      src: string
      alt: string
      width: number
      height: number
      className?: string
    }) => (
      <Img
        src={src}
        alt={alt}
        width={width}
        height={height}
        className={className}
      />
    ),
  } as unknown as typeof import('next/image')
})

vi.mock(import('@/components/shared/follower-share-actions'), () => ({
  FollowerShareActions: ({ className }: { className?: string }) => (
    <div
      data-pw='follower-share-actions'
      className={className}
    />
  ),
}))

vi.mock(import('@/components/lists/add-to-list-menu-item'), () => ({
  AddToListMenuItem: () => <span hidden />,
}))

vi.mock(import('@/components/shared/report-menu-item'), () => ({
  ReportMenuItem: () => <span hidden />,
}))

vi.mock(import('@/components/tags/add-tag-form'), () => ({
  AddTagForm: () => <span hidden />,
}))

vi.mock(import('@/components/shared/shared-byline'), () => ({
  SharedByline: ({ sharedByUser }: { sharedByUser?: { username?: string | null } }) =>
    sharedByUser?.username ? (
      <div>
        <span>Shared by</span>{' '}
        <a href={createUserPathname(sharedByUser.username)}>@{sharedByUser.username}</a>
      </div>
    ) : null,
}))
