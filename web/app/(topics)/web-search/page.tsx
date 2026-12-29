import type { Metadata } from 'next'
import { observeSectionRequest, renderStreamedSection } from '@/components/shared/stream-section'
import { SourceListRows } from '@/components/sources/source-list-skeleton'
import { Breadcrumbs } from '@/components/ui/breadcrumb'
import { ClientSearchForm } from '@/components/shared/client-search-form'
import { EmptyState } from '@/components/shared/empty-state'
import { ListSearchError } from '@/components/shared/list-search-error'
import { WebSearchListClient } from '@/components/web-search/web-search-list-client'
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
  const query = typeof params.query === 'string' ? params.query.trim() : undefined

  const translations = getTranslations()
  const request =
    query && query.length >= 3
      ? getWebSearch({ searchParams: { query } }).catch((err: unknown) => {
          const message = getListSearchErrorMessage(err)
          if (!message) throw err
          return { error: message }
        })
      : null
  const viewer = getCurrentUser()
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
          title={t('extracted.webSearch.page.webSearch_d04fc7d7')}
          description={t('extracted.webSearch.page.searchIndexedPagesAndUrls_2f8e51ac')}
        />
        <ClientSearchForm
          searchKind='web-search'
          searchParamName='query'
          defaultValue={query}
          placeholder={t('extracted.webSearch.page.searchTheWeb_e5e6bff7')}
          label={t('extracted.webSearch.page.webSearch_d04fc7d7')}
        />
        <div className='space-y-4'>
          {!query || !request ? (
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
                    initialData={result}
                    query={query}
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
