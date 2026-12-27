import { notFound, redirect } from 'next/navigation'
import type { Metadata } from 'next'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { PageWithAside } from '@/components/page-with-aside'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { getOAuthAuthorizationRequest } from '@/lib/api/server/oauth-authorization'
import { createNoIndexMetadata } from '@/lib/seo/metadata'
import { getTranslations } from '@/lib/i18n/get-translations'
import { getScopeCatalog } from '@/lib/api/server/scopes'
import { ConsentActions } from './consent-actions'
import { ConsentScopeSections } from './consent-scope-sections'

export const dynamic = 'force-dynamic'

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<{ request_id?: string }>
}): Promise<Metadata> {
  const { request_id: requestId } = await searchParams
  if (!requestId) return {}
  const currentUser = await getCurrentUser()
  if (!currentUser) return {}
  const response = await getOAuthAuthorizationRequest(requestId)
  if (!response) return {}
  const t = await getTranslations()
  return createNoIndexMetadata(t('shared.oauth.consent.metadataTitle'))
}

export default async function OAuthConsentPage({
  searchParams,
}: {
  searchParams: Promise<{ request_id?: string }>
}) {
  const { request_id: requestId } = await searchParams
  if (!requestId) notFound()
  const currentUser = await getCurrentUser()
  if (!currentUser) {
    const next = `/oauth/consent?request_id=${encodeURIComponent(requestId)}`
    redirect(`/login?next=${encodeURIComponent(next)}`)
  }
  const response = await getOAuthAuthorizationRequest(requestId)
  if (!response) notFound()
  const request = response.authorization_request
  const [catalog, t] = await Promise.all([getScopeCatalog(), getTranslations()])

  return (
    <PageWithAside showFooter={false}>
      <Card
        className='mx-auto max-w-xl'
        data-pw='oauth-consent-card'
      >
        <CardHeader>
          <CardTitle data-pw='oauth-consent-title'>
            {t('shared.oauth.consent.title', { clientName: request.client_name })}
          </CardTitle>
          <CardDescription>{t('shared.oauth.consent.description')}</CardDescription>
          {request.client_is_unverified && (
            <p
              className='rounded-md border border-amber-500/50 bg-amber-500/10 px-3 py-2 text-sm font-medium text-amber-900 dark:text-amber-200'
              data-pw='oauth-consent-unverified'
            >
              {t('shared.oauth.consent.unverifiedApp')}
            </p>
          )}
          <p
            className='break-all text-sm text-muted-foreground'
            data-pw='oauth-consent-client-hostname'
          >
            {request.client_hostname}
          </p>
        </CardHeader>
        <CardContent className='space-y-5'>
          <section aria-labelledby='oauth-resource-heading'>
            <h2
              id='oauth-resource-heading'
              className='text-sm font-medium'
            >
              {t('shared.oauth.consent.resourceHeading')}
            </h2>
            <p
              className='mt-1 break-all text-sm text-muted-foreground'
              data-pw='oauth-consent-resource'
            >
              {request.resource}
            </p>
          </section>
          <ConsentScopeSections
            catalog={catalog}
            scopes={request.scopes}
            sensitiveScopes={request.sensitive_scopes}
          />
          <p className='text-sm text-muted-foreground'>
            {t('shared.oauth.consent.passwordNotice')}
          </p>
          <ConsentActions requestId={request.id} />
        </CardContent>
      </Card>
    </PageWithAside>
  )
}
