export const dynamic = 'force-dynamic'

import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getCommunities } from '@/lib/api/server'
import { ApiError } from '@vouchington/api-client'
import type { Translator } from '@ts-shared/ui-messages'
import { getNameSearchTooLongMessage } from '@/lib/api/list-search-error'
import { ListSearchError } from '@/components/shared/list-search-error'
import type { CommunitiesSearchResponseBody } from '@/types/api-responses'
import { CommunityFilters } from '@/components/communities/community-filters'
import { CommunityList } from '@/components/communities/community-list'
import { Breadcrumbs } from '@/components/ui/breadcrumb'
import { Button } from '@/components/ui/button'
import { createTranslatedPageMetadata } from '@/lib/seo/translated-page-metadata'
import { createBreadcrumbSchema } from '@/lib/seo/structured-data-breadcrumbs'
import { createCollectionPageSchema, createItemListSchema } from '@/lib/seo/structured-data'
import { AnonymousStructuredDataScript } from '@/components/seo/anonymous-structured-data-script'
import { AboutVouchaAside } from '@/components/asides/about-voucha-aside'
import { PageWithAside } from '@/components/page-with-aside'
import { PageHeader } from '@/components/shared/page-header'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { communityHref } from '@/lib/links/entity-href'
import { buildBreadcrumbsForPath } from '@/lib/navigation/breadcrumbs'
import { getTranslations } from '@/lib/i18n/get-translations'

export function generateMetadata(): Promise<Metadata> {
  return createTranslatedPageMetadata({
    titleKey: 'extracted.communities.page.communities_c864f329',
    descriptionKey: 'shared.pages.descriptions.communities',
    path: '/communities',
  })
}

interface PageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

function buildCommunityItemListItems(
  data: CommunitiesSearchResponseBody | undefined,
): { name: string; url: string }[] {
  return (data?.results ?? [])
    .slice(0, 10)
    .reduce<{ name: string; url: string }[]>((acc, result) => {
      const community = data?.communities?.[result.id]
      if (community !== undefined) acc.push({ name: community.name, url: communityHref(community) })
      return acc
    }, [])
}

const VALID_SORTS = new Set(['discovery', 'members', 'name'])

function buildNormalizedSortRedirectPath(
  sortParam: string | undefined,
  q: string | undefined,
): string | null {
  if (!sortParam || VALID_SORTS.has(sortParam)) return null
  const clean = new URLSearchParams()
  if (q) clean.set('q', q)
  const qs = clean.toString()
  return `/communities${qs ? `?${qs}` : ''}`
}

/** A rejected search is data for the page; `errorMessage` is null when the API sent no text. */
async function readCommunities(
  searchParams: NonNullable<Parameters<typeof getCommunities>[0]>['searchParams'],
  tPromise: Promise<Translator>,
): Promise<{ data?: CommunitiesSearchResponseBody; errorMessage?: string | null }> {
  try {
    return { data: await getCommunities({ searchParams }) }
  } catch (err) {
    if (!(err instanceof ApiError) || (err.status !== 400 && err.status !== 422)) throw err
    const wordLimit = getNameSearchTooLongMessage(err, await tPromise)
    if (wordLimit) return { errorMessage: wordLimit }
    const errorData = err.data as Record<string, unknown> | undefined
    if (typeof errorData?.error === 'string') return { errorMessage: errorData.error }
    return { errorMessage: typeof errorData?.message === 'string' ? errorData.message : null }
  }
}

export default async function CommunitiesPage({ searchParams }: PageProps) {
  const params = await searchParams
  const q = typeof params.q === 'string' ? params.q : undefined
  const sortParam = typeof params.sort === 'string' ? params.sort : undefined
  const after = typeof params.after === 'string' ? params.after : undefined
  const hasListItems = params.has_list_items === 'true' ? true : undefined

  const redirectPath = buildNormalizedSortRedirectPath(sortParam, q)
  if (redirectPath) redirect(redirectPath)

  const sort = sortParam || 'discovery'

  const queryParams = {
    q,
    sort,
    ...(after ? { after } : {}),
    ...(hasListItems ? { has_list_items: true } : {}),
  }

  const tPromise = getTranslations()
  const [t, currentUser, { data, errorMessage }] = await Promise.all([
    tPromise,
    getCurrentUser(),
    readCommunities(queryParams, tPromise),
  ])
  const searchError =
    errorMessage === null
      ? t('extracted.communities.page.invalidSearchQuery_7a4e91cd')
      : errorMessage

  const breadcrumbItems = buildBreadcrumbsForPath('/communities', {
    isAuthenticated: !!currentUser,
    userRoles: currentUser?.roles ?? [],
    tail: [
      { nameKey: 'extracted.intents.productSocial.communities_c864f329', path: '/communities' },
    ],
  })

  const communityItemListItems = buildCommunityItemListItems(data)

  return (
    <PageWithAside aside={AboutVouchaAside}>
      <div className='space-y-4'>
        <AnonymousStructuredDataScript
          data={createCollectionPageSchema({
            title: t('extracted.communities.page.communities_c864f329'),
            description: t('shared.pages.descriptions.communities'),
            path: '/communities',
          })}
        />
        {breadcrumbItems.length > 0 && (
          <AnonymousStructuredDataScript data={createBreadcrumbSchema(breadcrumbItems, t)} />
        )}
        <AnonymousStructuredDataScript
          data={createItemListSchema(
            communityItemListItems,
            t('extracted.communities.page.communities_c864f329'),
          )}
        />
        <Breadcrumbs items={breadcrumbItems} />
        <div className='flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between pr-12'>
          <PageHeader
            title={t('extracted.communities.page.communities_c864f329')}
            description={t('extracted.communities.page.discoverAndJoinCommunities_3e08c1f2')}
            dataPw='communities-page-heading'
          />
          {currentUser && (
            <Button
              asChild
              className='shrink-0'
            >
              <Link
                href='/communities/create'
                prefetch={false}
                data-pw='communities-create-cta'
              >
                {t('extracted.communities.page.createCommunity_62cdc055')}
              </Link>
            </Button>
          )}
        </div>
        <CommunityFilters />
        {searchError ? (
          <ListSearchError
            t={t}
            message={searchError}
          />
        ) : (
          <CommunityList
            data={data!}
            nextPageEndpoint='/api/v1/communities'
            nextPageParams={{
              sort,
              ...(q ? { q } : {}),
              ...(hasListItems ? { has_list_items: true } : {}),
            }}
          />
        )}
      </div>
    </PageWithAside>
  )
}
