import { SessionRenewal } from '@/components/auth/session-renewal'
import { getSessionRenewalNext } from '@/lib/auth/session-renewal-url'
import { translatedNoIndexMetadata } from '@/lib/seo/translated-metadata'

export const dynamic = 'force-dynamic'
export const generateMetadata = translatedNoIndexMetadata(
  'extracted.comments.commentSignInPrompt.signIn_bfd402b2',
)

export default async function SessionRenewalPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const query = await searchParams
  const next = Array.isArray(query.next) ? query.next[0] : query.next
  return <SessionRenewal next={getSessionRenewalNext(next)} />
}
