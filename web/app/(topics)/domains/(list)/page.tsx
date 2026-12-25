import type { Metadata } from 'next'
import { observeSectionRequest, renderStreamedSection } from '@/components/shared/stream-section'
import { DomainListRows } from '@/components/domains/domain-list-skeleton'
import { Breadcrumbs } from '@/components/ui/breadcrumb'
import { DomainsSearchForm } from '@/components/domains/domains-search-form'
import { BlockHostnameQuickAdd } from '@/components/domains/block-hostname-quick-add'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { getHostnames } from '@/lib/api/server/hostnames'
import { createTranslatedPageMetadata } from '@/lib/seo/translated-page-metadata'
import { createBreadcrumbSchema } from '@/lib/seo/structured-data-breadcrumbs'
import { createCollectionPageSchema } from '@/lib/seo/structured-data'
import { AnonymousStructuredDataScript } from '@/components/seo/anonymous-structured-data-script'
import { PageWithAside } from '@/components/page-with-aside'
import { PageHeader } from '@/components/shared/page-header'
import { buildBreadcrumbsForPath } from '@/lib/navigation/breadcrumbs'
import { DomainsListClient } from './domains-list-client'
import { getTranslations } from '@/lib/i18n/get-translations'

export function generateMetadata(): Promise<Metadata> {
  return createTranslatedPageMetadata({
    titleKey: 'extracted.domains.page.domains_ced67718',
    descriptionKey: 'shared.pages.descriptions.domains',
    path: '/domains',
  })
}

export const dynamic = 'force-dynamic'

interface PageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

function isBooleanFilter(value: string | string[] | undefined) {
  return value === 'true' || value === 'false'
}

function isAdministrator(user: Awaited<ReturnType<typeof getCurrentUser>>) {
  return user?.roles.includes('administrator') ?? false
}

function buildFilters(
  params: Record<string, string | string[] | undefined>,
  query: string | undefined,
  isAdmin: boolean,
) {
  const adminFilter = (value: string | string[] | undefined) =>
    isAdmin && (value === 'true' || value === 'false') ? value : undefined
  return {
    query,
    is_blocked: adminFilter(params.blocked),
    is_crawlable: adminFilter(params.crawlable),
  }
}

export default async function DomainsPage({ searchParams }: PageProps) {
  const params = await searchParams
  const query =
    typeof params.q === 'string'
      ? params.q
      : typeof params.query === 'string'
        ? params.query
        : undefined
  const viewer = getCurrentUser()
  // The admin-only filters need the viewer's role; every other list request can start now.
  const filtersRequest =
    isBooleanFilter(params.blocked) || isBooleanFilter(params.crawlable)
      ? viewer.then(user => buildFilters(params, query, isAdministrator(user)))
      : Promise.resolve(buildFilters(params, query, false))
  const translations = getTranslations()
  const request = filtersRequest.then(async filters => ({
    filters,
    data: await getHostnames({ searchParams: filters }),
  }))
  observeSectionRequest(request, 'domains/domain-list', viewer)
  const [t, currentUser, filters] = await Promise.all([translations, viewer, filtersRequest])
  const isAdmin = isAdministrator(currentUser)
  const { is_blocked: blocked, is_crawlable: crawlable } = filters

  const breadcrumbItems = buildBreadcrumbsForPath('/domains', {
    isAuthenticated: !!currentUser,
    userRoles: currentUser?.roles ?? [],
    tail: [
      { name: t('extracted.commandSearch.resultGroupsExtra.domains_ced67718'), path: '/domains' },
    ],
  })

  return (
    <PageWithAside showFooter={false}>
      <div className='space-y-4'>
        <AnonymousStructuredDataScript
          data={createCollectionPageSchema({
            title: t('extracted.domains.page.domains_ced67718'),
            description: t('shared.pages.descriptions.domains'),
            path: '/domains',
          })}
        />
        {breadcrumbItems.length > 0 && (
          <AnonymousStructuredDataScript data={createBreadcrumbSchema(breadcrumbItems, t)} />
        )}
        <Breadcrumbs items={breadcrumbItems} />
        <PageHeader
          title={t('extracted.domains.page.domains_ced67718')}
          description={t('extracted.domains.page.searchDomainsInspectTheLinkedTopic_6a8e3d17')}
        />
        <DomainsSearchForm
          defaultQuery={query}
          isAdmin={isAdmin}
          defaultBlocked={blocked}
          defaultCrawlable={crawlable}
        />
        <BlockHostnameQuickAdd isAdmin={isAdmin} />
        {await renderStreamedSection(
          !!currentUser,
          request,
          t,
          ({ data }) => (
            <DomainsListClient
              initialData={data}
              isAdmin={isAdmin}
              signedIn={!!currentUser}
              searchParams={filters}
            />
          ),
          <DomainListRows />,
        )}
      </div>
    </PageWithAside>
  )
}
