import { createNavMock, navMockModule } from '@/test-helpers/next-navigation-mock'
import { createNextLinkMock } from '@/test-helpers/components/topics/next-link-dynamic-mocks'
import { configure, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { AppSidebar } from '@/components/app-sidebar'
import { SidebarProvider } from '@/components/ui/sidebar'
import { AuthProvider } from '@/lib/auth/auth-provider'

configure({ testIdAttribute: 'data-pw' })

vi.mock(import('next/navigation'), () => navMockModule)

vi.mock(import('next/link'), () => createNextLinkMock())

// The sidebar loads these on demand, for signed-in people.
vi.mock(import('../messages/messages-sidebar-group'), () => ({
  MessagesSidebarGroup: () => null,
}))

vi.mock(
  import('../communities/communities-sidebar-group'),
  () =>
    ({
      CommunitiesSidebarGroup: () => null,
    }) as unknown as typeof import('../communities/communities-sidebar-group'),
)

vi.mock(
  import('../lists/lists-sidebar-group'),
  () =>
    ({
      ListsSidebarGroup: () => null,
    }) as unknown as typeof import('../lists/lists-sidebar-group'),
)

describe('signed-out sidebar on a public page in a section that needs an account', () => {
  // `/plans` is in Settings. The sidebar and its section switcher each resolve the section.
  it('shows News in the sidebar and in the section switcher', () => {
    createNavMock().setPathname('/plans')
    render(
      <AuthProvider initialUser={null}>
        <SidebarProvider>
          <AppSidebar />
        </SidebarProvider>
      </AuthProvider>,
    )

    expect(screen.getByTestId('intent-switcher-trigger')).toHaveTextContent('News')
    expect(screen.getByTestId('sidebar-nav-all-news')).toBeInTheDocument()
    expect(screen.queryByTestId('settings-sidebar-account-group')).toBeNull()
  })
})
