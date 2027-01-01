import type { Metadata } from 'next'
import { FediverseFilters } from './search-controls'
import { notFound } from 'next/navigation'
import { getFediverseSearch } from '@/lib/api/server/fediverse'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { getEffectiveServerFeatureFlag } from '@/lib/feature-flags/server'
import { buildBreadcrumbsForPath } from '@/lib/navigation/breadcrumbs'
import { Breadcrumbs } from '@/components/ui/breadcrumb'
import { PageWithAside } from '@/components/page-with-aside'
import { createTranslatedPageMetadata } from '@/lib/seo/translated-page-metadata'
import { FilterBar } from '@/components/shared/filter-bar'
import { FEDIVERSE_PROVIDERS, type FediverseProvider } from '@/types/fediverse-search'
import { ProviderBucket } from './provider-bucket'

export const dynamic = 'force-dynamic'

export function generateMetadata(): Promise<Metadata> {
  return createTranslatedPageMetadata({
    titleKey: 'extracted.commandSearch.resultGroupsExtra.fediverse_5b02ab9d',
    descriptionKey: 'shared.pages.descriptions.fediverse',
    path: '/fediverse',
  })
}

interface PageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

export default async function FediversePage({ searchParams }: PageProps) {
  const currentUser = await getCurrentUser()
  if (!(await getEffectiveServerFeatureFlag('fediverse'))) notFound()

  const params = await searchParams
  const q = typeof params.q === 'string' ? params.q.trim() : ''
  const providerParam = typeof params.provider === 'string' ? params.provider : undefined
  const providers = getSelectedProviders(providerParam)
  const data = q
    ? await getFediverseSearch({ q, providers, limit: 10 }).catch(() => ({ buckets: [] }))
    : { buckets: [] }
  const breadcrumbItems = buildBreadcrumbsForPath('/fediverse', {
    isAuthenticated: currentUser != null,
    userRoles: currentUser?.roles ?? [],
    tail: [{ name: 'Fediverse', path: '/fediverse' }],
  })

  return (
    <PageWithAside showFooter={false}>
      <div className='space-y-5'>
        <Breadcrumbs items={breadcrumbItems} />
        <header>
          <h1 className='text-2xl font-semibold tracking-tight'>Fediverse</h1>
          <p className='mt-1 text-sm text-muted-foreground'>
            Search PeerTube, Mastodon, Lemmy, and Bluesky.
          </p>
        </header>
        <FilterBar viewToggle={null}>
          <FediverseFilters />
        </FilterBar>
        <div className='space-y-4'>
          {q ? (
            data.buckets.length > 0 ? (
              data.buckets.map(bucket => (
                <ProviderBucket
                  key={bucket.provider}
                  bucket={bucket}
                />
              ))
            ) : (
              <p className='text-sm text-muted-foreground'>No Fediverse results found.</p>
            )
          ) : (
            <p className='text-sm text-muted-foreground'>Enter a search term to start.</p>
          )}
        </div>
      </div>
    </PageWithAside>
  )
}

function getSelectedProviders(provider: string | undefined): FediverseProvider[] | undefined {
  if (isFediverseProvider(provider)) {
    return [provider]
  }
  return undefined
}

function isFediverseProvider(provider: string | undefined): provider is FediverseProvider {
  return FEDIVERSE_PROVIDERS.includes(provider as FediverseProvider)
}
