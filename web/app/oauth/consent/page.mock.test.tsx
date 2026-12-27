import '@/test-helpers/i18n/mock-json-messages'
import type { ReactNode } from 'react'
import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { OAuthAuthorizationRequestResponse } from '@/types/oauth-authorization'
import type { ScopeCatalogResponse } from '@/types/scopes'
import scopeCatalogFixture from '../../../../api-fixtures/v1/responses/shared.scopes.catalog.json'

const { mockGetCurrentUser, mockGetAuthorizationRequest, mockNotFound, mockRedirect } = vi.hoisted(
  () => ({
    mockGetCurrentUser: vi.fn<VitestLooseMock>(),
    mockGetAuthorizationRequest: vi.fn<VitestLooseMock>(),
    mockNotFound: vi.fn<VitestLooseMock>(() => {
      throw new Error('NEXT_NOT_FOUND')
    }),
    mockRedirect: vi.fn<VitestLooseMock>((url: string) => {
      throw new Error(`NEXT_REDIRECT:${url}`)
    }),
  }),
)

vi.mock(
  import('next/navigation'),
  () =>
    ({
      notFound: mockNotFound,
      redirect: mockRedirect,
    }) as unknown as typeof import('next/navigation'),
)

vi.mock(import('@/lib/auth/get-current-user'), () => ({
  getCurrentUser: mockGetCurrentUser,
}))

vi.mock(import('@/lib/api/server/oauth-authorization'), () => ({
  getOAuthAuthorizationRequest: mockGetAuthorizationRequest,
}))

vi.mock(import('@/lib/seo/metadata'), () => ({
  createNoIndexMetadata: vi.fn<VitestLooseMock>((title?: string) => ({
    title,
    robots: { index: false },
  })),
}))

vi.mock(import('@/components/page-with-aside'), () => ({
  PageWithAside: ({ children }: { children: ReactNode }) => <main>{children}</main>,
}))

vi.mock(import('./consent-actions'), () => ({
  ConsentActions: ({ requestId }: { requestId: string }) => (
    <div data-testid='consent-actions'>{requestId}</div>
  ),
}))

vi.mock(import('@/lib/api/server/scopes'), () => ({
  getScopeCatalog: async (): Promise<ScopeCatalogResponse> =>
    scopeCatalogFixture as ScopeCatalogResponse,
}))

import OAuthConsentPage, { generateMetadata } from './page'

const authorizationRequest: OAuthAuthorizationRequestResponse = {
  authorization_request: {
    id: 'request-1',
    client_name: 'Example app',
    client_hostname: 'app.example',
    client_is_unverified: true,
    resource: 'https://api.voucha.ai/api/v1/mcp',
    scopes: ['topics:read'],
    sensitive_scopes: [],
    expires_at: '2026-09-20T21:00:00.000Z',
  },
}

describe('OAuthConsentPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockGetCurrentUser.mockResolvedValue({ id: 'user-1' })
    mockGetAuthorizationRequest.mockResolvedValue(authorizationRequest)
  })

  it('returns not found without a request identifier', async () => {
    await expect(OAuthConsentPage({ searchParams: Promise.resolve({}) })).rejects.toThrow(
      'NEXT_NOT_FOUND',
    )
    expect(mockGetCurrentUser).not.toHaveBeenCalled()
  })

  it('redirects anonymous users to login with the consent return path', async () => {
    mockGetCurrentUser.mockResolvedValue(null)

    await expect(
      OAuthConsentPage({ searchParams: Promise.resolve({ request_id: 'request/1' }) }),
    ).rejects.toThrow('NEXT_REDIRECT:/login?next=%2Foauth%2Fconsent%3Frequest_id%3Drequest%252F1')
    expect(mockGetAuthorizationRequest).not.toHaveBeenCalled()
  })

  it('returns not found when the authorization request no longer exists', async () => {
    mockGetAuthorizationRequest.mockResolvedValue(null)

    await expect(
      OAuthConsentPage({ searchParams: Promise.resolve({ request_id: 'missing' }) }),
    ).rejects.toThrow('NEXT_NOT_FOUND')
    expect(mockGetAuthorizationRequest).toHaveBeenCalledWith('missing')
  })

  it('renders the client, resource, scopes, and matching decision controls', async () => {
    mockGetAuthorizationRequest.mockResolvedValue({
      authorization_request: {
        ...authorizationRequest.authorization_request,
        scopes: ['post-relations.owned-private:write'],
        sensitive_scopes: ['post-relations.owned-private:write'],
      },
    })
    const ui = await OAuthConsentPage({
      searchParams: Promise.resolve({ request_id: 'request-1' }),
    })
    render(ui)

    expect(screen.getByText('Example app wants access to Vouchington')).toBeInTheDocument()
    expect(screen.getByText('app.example')).toBeInTheDocument()
    expect(screen.getByText('Unverified app')).toBeInTheDocument()
    expect(screen.getByText('https://api.voucha.ai/api/v1/mcp')).toBeInTheDocument()
    expect(screen.getByText('post-relations.owned-private:write')).toBeInTheDocument()
    expect(
      screen.getByText(
        'Allow this credential to add relations and tags to your own private posts.',
      ),
    ).toBeInTheDocument()
    expect(screen.getByTestId('consent-actions')).toHaveTextContent('request-1')
  })

  it('separates financial permissions and explains excluded umbrella access', async () => {
    mockGetAuthorizationRequest.mockResolvedValue({
      authorization_request: {
        ...authorizationRequest.authorization_request,
        scopes: ['mcp.user:read', 'financial-profile:read', 'spending:read'],
        sensitive_scopes: ['financial-profile:read', 'spending:read'],
      },
    })
    render(await OAuthConsentPage({ searchParams: Promise.resolve({ request_id: 'request-1' }) }))
    expect(screen.getByText('Sensitive permissions: explicit access')).toBeInTheDocument()
    expect(screen.getByText(/Read your credit score range/)).toBeInTheDocument()
    expect(screen.getByText(/Read your spending categories/)).toBeInTheDocument()
    expect(screen.getByText(/excluding financial profile and spending/)).toBeInTheDocument()
    const financial = screen.getByText('financial-profile:read')
    expect(financial.closest('ul')).toHaveAttribute('data-pw', 'oauth-consent-sensitive-scopes')
    expect(screen.getByText('mcp.user:read').closest('ul')).toHaveAttribute(
      'data-pw',
      'oauth-consent-scopes',
    )
  })

  it('renders one audience section for each requested server with sensitivity inside it', async () => {
    mockGetAuthorizationRequest.mockResolvedValue({
      authorization_request: {
        ...authorizationRequest.authorization_request,
        scopes: ['mcp.user:read', 'community-moderation:read', 'topic-claims:read'],
        sensitive_scopes: ['topic-claims:read'],
      },
    })
    render(await OAuthConsentPage({ searchParams: Promise.resolve({ request_id: 'request-1' }) }))
    const account = screen.getByRole('heading', { name: 'Your account' }).closest('section')!
    const moderation = screen
      .getByRole('heading', { name: 'Community moderation' })
      .closest('section')!
    const brand = screen.getByRole('heading', { name: 'Brand tools' }).closest('section')!
    expect(account).toHaveTextContent('mcp.user:read')
    expect(moderation).toHaveTextContent('community-moderation:read')
    expect(brand).toHaveTextContent('topic-claims:read')
    expect(brand).toHaveTextContent('Sensitive permissions')
    expect(account).not.toHaveTextContent('topic-claims:read')
  })

  it('shows the Client ID Metadata Document hostname with the reviewed client name', async () => {
    mockGetAuthorizationRequest.mockResolvedValue({
      authorization_request: {
        ...authorizationRequest.authorization_request,
        client_name: 'Reviewed app',
        client_hostname: 'client.example',
        client_is_unverified: false,
      },
    })
    render(
      await OAuthConsentPage({
        searchParams: Promise.resolve({ request_id: 'request-1' }),
      }),
    )

    expect(screen.getByText('Reviewed app wants access to Vouchington')).toBeInTheDocument()
    expect(screen.getByText('client.example')).toBeInTheDocument()
    expect(screen.queryByText('Unverified app')).not.toBeInTheDocument()
  })

  describe('generateMetadata', () => {
    it('returns empty metadata without a request id', async () => {
      await expect(generateMetadata({ searchParams: Promise.resolve({}) })).resolves.toEqual({})
      expect(mockGetCurrentUser).not.toHaveBeenCalled()
    })

    it('returns empty metadata when signed out', async () => {
      mockGetCurrentUser.mockResolvedValue(null)

      await expect(
        generateMetadata({ searchParams: Promise.resolve({ request_id: 'request-1' }) }),
      ).resolves.toEqual({})
      expect(mockGetAuthorizationRequest).not.toHaveBeenCalled()
    })

    it('returns empty metadata when the authorization request is missing', async () => {
      mockGetAuthorizationRequest.mockResolvedValue(null)

      await expect(
        generateMetadata({ searchParams: Promise.resolve({ request_id: 'missing' }) }),
      ).resolves.toEqual({})
    })

    it('returns titled noindex metadata when the request is accessible', async () => {
      const metadata = await generateMetadata({
        searchParams: Promise.resolve({ request_id: 'request-1' }),
      })

      expect(metadata).toEqual({ title: 'Authorize access', robots: { index: false } })
    })
  })
})
