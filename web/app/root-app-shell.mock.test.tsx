import { isValidElement, type ReactElement, type ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { AuthProvider } from '@/lib/auth/auth-provider'
import { RateLimitMessages } from '@/lib/i18n/rate-limit-messages'
import { UiLocaleProvider } from '@/lib/i18n/ui-locale-provider'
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
      alwaysApprove: false,
      contentLimits: null,
      currentUser: privateUser,
      globalFeatureFlags: {},
      isStandaloneLandingPage: true,
      catalogPathname: '/',
      mainContent: <main />,
      navIntentOverride: null,
      runtimePublicConfig: {},
      uiLocale: 'en',
      uiMessages: {},
    })
    const authProvider = findElementByType(tree, AuthProvider)

    expect(authProvider).not.toBeNull()
    expect((authProvider!.props as { initialUser: unknown }).initialUser).toStrictEqual({
      id: 'user-1',
      roles: ['user'],
      account_type: 'ai_agent',
      username: 'private-name',
    })
  })

  it('translates rate limit messages on every page', () => {
    const tree = RootAppShell({
      alwaysApprove: false,
      contentLimits: null,
      currentUser: null,
      globalFeatureFlags: {},
      isStandaloneLandingPage: false,
      catalogPathname: '/',
      mainContent: <main />,
      navIntentOverride: null,
      runtimePublicConfig: {},
      uiLocale: 'es',
      uiMessages: {},
    })

    expect(
      findElementByType(findElementByType(tree, UiLocaleProvider), RateLimitMessages),
    ).not.toBeNull()
  })
})
