import { isValidElement, type ReactElement, type ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { HackerNewsConfigProvider } from '@/components/hacker-news/hacker-news-config-provider'
import { AuthProvider } from '@/lib/auth/auth-provider'
import type { User } from '@/types/user'
import { RootAppShell } from './root-app-shell'

// This test inspects the auth projection, rather than rendering the shell’s lazy UI children.
vi.mock(import('@/components/my/email-verification-recovery-dialog'), () => ({
  EmailVerificationRecoveryDialog: () => <span hidden />,
}))
vi.mock(import('@/components/app-sidebar'), () => ({ AppSidebar: () => <aside /> }))
vi.mock(import('@/components/navbar'), () => ({ Navbar: () => <nav /> }))

function findElementByType(node: ReactNode, type: ReactElement['type']): ReactElement | null {
  if (!isValidElement(node)) return null
  if (node.type === type) return node

  const children = (node.props as { children?: ReactNode }).children
  const childNodes = Array.isArray(children) ? children : [children]
  return childNodes.reduce<ReactElement | null>(
    (match, child) => match ?? findElementByType(child, type),
    null,
  )
}

describe('RootAppShell auth boundary', () => {
  it('passes only the exact client auth projection to AuthProvider', () => {
    const privateUser: User = {
      id: 'user-1',
      roles: ['user'],
      username: 'private-name',
      email_address: 'tests+root-shell-boundary-c83e@voucha.ai',
      account_type: 'ai_agent',
      suspended_reason: 'private reason',
    }

    const tree = RootAppShell({
      contentLimits: null,
      currentUser: privateUser,
      globalFeatureFlags: {},
      hackerNewsConfig: { references_visible: true, post_time_range_cap: '1y' },
      isStandaloneLandingPage: true,
      initialPathname: '/',
      mainContent: <main />,
      runtimePublicConfig: {},
      uiLocale: 'en',
      uiMessages: {},
    })
    expect(findElementByType(tree, HackerNewsConfigProvider)?.key).toBeNull()
    const authProvider = findElementByType(tree, AuthProvider)

    expect(authProvider).not.toBeNull()
    expect((authProvider!.props as { initialUser: unknown }).initialUser).toStrictEqual({
      id: 'user-1',
      roles: ['user'],
      account_type: 'ai_agent',
      username: 'private-name',
    })
  })
})
