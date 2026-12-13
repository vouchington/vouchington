import type { ReactNode } from 'react'
import { configure } from '@testing-library/react'
import { vi } from 'vitest'

configure({ testIdAttribute: 'data-pw' })

import {
  createNextDynamicMock,
  createNextLinkMock,
} from '@/test-helpers/components/topics/next-link-dynamic-mocks'
import { Button } from '@/components/ui/button'
import { Navbar as NavbarComponent } from '@/components/navbar'
import { toClientAuthUser, toProfileMenuUser } from '@/lib/auth/client-auth-user'
import type { User } from '@/types/user'

let mockCurrentUser: User | null = null

export function setNavbarUser(user: User | null) {
  mockCurrentUser = user
}

export function navbarUnderTest(Navbar: typeof NavbarComponent = NavbarComponent) {
  return <Navbar profileMenuUser={mockCurrentUser ? toProfileMenuUser(mockCurrentUser) : null} />
}

vi.mock(import('next/link'), () => createNextLinkMock())

const mockPathname = vi.hoisted(() => vi.fn<VitestLooseMock>(() => '/'))

const mockPush = vi.hoisted(() => vi.fn<VitestLooseMock>())

// A dialog module's export is read each time its import function runs, so these count the
// lazy-load and preload imports without depending on module cache order.
const dialogImportReads = vi.hoisted(() => ({
  commandSearch: vi.fn<VitestLooseMock>(),
  writeDialog: vi.fn<VitestLooseMock>(),
}))

export { dialogImportReads, mockPathname, mockPush }

vi.mock(
  import('next/navigation'),
  () =>
    ({
      usePathname: mockPathname,
      useRouter: () => ({ push: mockPush }),
    }) as unknown as typeof import('next/navigation'),
)

vi.mock(import('next/dynamic'), () => createNextDynamicMock())

vi.mock(import('@/components/navbar/profile-menu'), () => ({
  ProfileMenu: ({ user, onLogout }) => (
    <Button
      type='button'
      onClick={onLogout}
    >
      {user.displayLabel} Sign out
    </Button>
  ),
}))
vi.mock(import('@/components/keyboard-shortcuts-dialog'), () => ({
  KeyboardShortcutsDialog: () => <div data-pw='keyboard-shortcuts-dialog' />,
}))

vi.mock(import('@/components/command-search'), () => ({
  get CommandSearch() {
    dialogImportReads.commandSearch()
    return ({ open }: { open: boolean }) => (
      <div
        data-open={String(open)}
        data-pw='command-search'
      />
    )
  },
}))

vi.mock(import('@/components/navbar/write-dialog'), () => ({
  get WriteDialog() {
    dialogImportReads.writeDialog()
    return ({ open }: { open: boolean }) => (
      <div
        data-open={String(open)}
        data-pw='write-dialog'
      />
    )
  },
}))

vi.mock(import('@/components/notifications/inbox-button'), () => ({
  InboxButton: () => <div data-pw='inbox-button' />,
}))

vi.mock(import('@/lib/auth/logout'), () => ({
  logout: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/auth/context'), () => ({
  useAuth: () => ({
    currentUser: mockCurrentUser ? toClientAuthUser(mockCurrentUser) : null,
    isAuthenticated: mockCurrentUser !== null,
  }),
}))

vi.mock(
  import('sonner'),
  () =>
    ({
      toast: {
        error: vi.fn<VitestLooseMock>(),
        success: vi.fn<VitestLooseMock>(),
      },
    }) as unknown as typeof import('sonner'),
)

vi.mock(
  import('@/components/ui/sidebar'),
  () =>
    ({
      SidebarTrigger: (props: Record<string, unknown>) => (
        <button
          type='button'
          data-pw='sidebar-trigger'
          {...props}
        />
      ),
    }) as unknown as typeof import('@/components/ui/sidebar'),
)

vi.mock(
  import('@/components/ui/dropdown-menu'),
  () =>
    ({
      DropdownMenu: ({ children }: { children: ReactNode }) => <div>{children}</div>,
      DropdownMenuTrigger: ({ children }: { children: ReactNode; asChild?: boolean }) => (
        <div>{children}</div>
      ),
      DropdownMenuContent: ({ children }: { children: ReactNode }) => <div>{children}</div>,
      DropdownMenuItem: ({
        children,
        asChild,
        ...props
      }: {
        children: ReactNode
        asChild?: boolean
        [k: string]: unknown
      }) => (asChild ? children : <div {...props}>{children}</div>),
      DropdownMenuLabel: ({ children }: { children: ReactNode }) => <div>{children}</div>,
      DropdownMenuSeparator: () => <hr />,
    }) as unknown as typeof import('@/components/ui/dropdown-menu'),
)

export const testUser: User = {
  account_type: null,
  id: 'u1',
  username: 'testuser',
  email_address: 'tests+test@voucha.ai',
  roles: ['user'],
}
