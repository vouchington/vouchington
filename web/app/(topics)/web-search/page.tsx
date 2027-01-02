import type { Metadata } from 'next'
import Link from 'next/link'
import { observeSectionRequest, renderStreamedSection } from '@/components/shared/stream-section'
import { SourceListRows } from '@/components/sources/source-list-skeleton'
import { Breadcrumbs } from '@/components/ui/breadcrumb'
import { ClientSearchForm } from '@/components/shared/client-search-form'
import { EmptyState } from '@/components/shared/empty-state'
import { ListSearchError } from '@/components/shared/list-search-error'
import { WebSearchListClient } from '@/components/web-search/web-search-list-client'
import { VouchLinkButton } from '@/components/web-search/vouch-link-button'
import { WebSearchTabs } from '@/components/web-search/web-search-tabs'
import {
  parseSearchSort,
  parseWebSearchScope,
  webSearchHref,
} from '@/components/web-search/web-search-href'
import { Button } from '@/components/ui/button'
import { buildLoginHref } from '@/lib/auth/login-url'
import { getWebSearch } from '@/lib/api/server/web-search'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { getListSearchErrorMessage, isListSearchErrorResult } from '@/lib/api/list-search-error'
import { createTranslatedPageMetadata } from '@/lib/seo/translated-page-metadata'
import { createBreadcrumbSchema } from '@/lib/seo/structured-data-breadcrumbs'
import { createCollectionPageSchema } from '@/lib/seo/structured-data'
import { AnonymousStructuredDataScript } from '@/components/seo/anonymous-structured-data-script'
import { PageWithAside } from '@/components/page-with-aside'
import { PageHeader } from '@/components/shared/page-header'
import { buildBreadcrumbsForPath } from '@/lib/navigation/breadcrumbs'
import { getTranslations } from '@/lib/i18n/get-translations'

export function generateMetadata(): Promise<Metadata> {
  return createTranslatedPageMetadata({
    titleKey: 'extracted.webSearch.page.webSearch_d04fc7d7',
    descriptionKey: 'shared.pages.descriptions.webSearch',
    path: '/web-search',
  })
}

export const dynamic = 'force-dynamic'

interface PageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

export default async function WebSearchPage({ searchParams }: PageProps) {
  const params = await searchParams
  const query = typeof params.query === 'string' ? params.query.trim() : ''
  const scope = parseWebSearchScope(params.scope)

  const sort = parseSearchSort(scope, params.sort)
  const translations = getTranslations()
  const viewer = getCurrentUser()
  // Links from followed people need a signed-in viewer, so only that scope waits for the session.
  const needsSignIn = scope === 'following' && !(await viewer)
  const request =
    !needsSignIn && (scope !== 'web' || query.length >= 3)
      ? getWebSearch({
          searchParams: {
            ...(sort && { sort }),
            ...(query && { query }),
            ...(scope !== 'web' && { scope }),
          },
        }).catch((err: unknown) => {
          const message = getListSearchErrorMessage(err)
          if (!message) throw err
          return { error: message }
        })
      : null
  if (request) observeSectionRequest(request, 'web-search/results', viewer)
  const [t, currentUser] = await Promise.all([translations, viewer])

  const breadcrumbItems = buildBreadcrumbsForPath('/web-search', {
    isAuthenticated: !!currentUser,
    userRoles: currentUser?.roles ?? [],
    tail: [{ name: t('extracted.webSearch.page.webSearch_d04fc7d7'), path: '/web-search' }],
  })

  return (
    <PageWithAside showFooter={false}>
      <div className='space-y-4'>
        <AnonymousStructuredDataScript
          data={createCollectionPageSchema({
            title: t('extracted.webSearch.page.webSearch_d04fc7d7'),
            description: t('shared.pages.descriptions.webSearch'),
            path: '/web-search',
          })}
        />
        {breadcrumbItems.length > 0 && (
          <AnonymousStructuredDataScript data={createBreadcrumbSchema(breadcrumbItems, t)} />
        )}
        <Breadcrumbs items={breadcrumbItems} />
        <PageHeader
          actions={
            <VouchLinkButton
              loginReturnHref={currentUser ? undefined : webSearchHref(scope, query, sort)}
            />
          }
          title={t('extracted.webSearch.page.webSearch_d04fc7d7')}
          description={t('shared.webSearch.description')}
        />
        <ClientSearchForm
          searchKind='web-search'
          searchParamName='query'
          defaultValue={query}
          placeholder={t('extracted.webSearch.page.searchTheWeb_e5e6bff7')}
          label={t('extracted.webSearch.page.webSearch_d04fc7d7')}
        />
        <p className='text-xs text-muted-foreground'>{t('shared.webSearch.siteHint')}</p>
        <WebSearchTabs
          sort={sort}
          needsSignIn={needsSignIn}
          scope={scope}
          query={query}
        />
        <div className='space-y-4'>
          {needsSignIn ? (
            <EmptyState
              icon='search'
              title={t('shared.webSearch.signIn.title')}
              description={t('shared.webSearch.signIn.description')}
            >
              <Button asChild>
                <Link
                  href={buildLoginHref({
                    next: webSearchHref(scope, query, sort),
                    intent: 'follow',
                  })}
                  prefetch={false}
                  data-pw='web-search-following-login'
                >
                  {t('shared.webSearch.signIn.action')}
                </Link>
              </Button>
            </EmptyState>
          ) : !request ? (
            <EmptyState
              icon='search'
              title={t('extracted.webSearch.page.searchTheWeb_0d3d9dd6')}
              description={t('extracted.webSearch.page.enterAtLeast3Characters_7a19c3d1')}
            />
          ) : (
            await renderStreamedSection(
              !!currentUser,
              request,
              t,
              result =>
                isListSearchErrorResult(result) ? (
                  <ListSearchError
                    t={t}
                    message={result.error}
                  />
                ) : (
                  <WebSearchListClient
                    sort={sort}
                    key={webSearchHref(scope, query, sort)}
                    initialData={result}
                    query={query}
                    scope={scope}
                  />
                ),
              <SourceListRows />,
            )
          )}
        </div>
      </div>
    </PageWithAside>
  )
}
