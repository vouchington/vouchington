export const dynamic = 'force-dynamic'

import { notFound } from 'next/navigation'
import { PageHeader } from '@/components/shared/page-header'
import { getTranslations } from '@/lib/i18n/get-translations'
import { createNoIndexMetadata } from '@/lib/seo/metadata'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { getModmailThreadServer, getModmailThreadMessagesServer } from '@/lib/api/server/modmail'
import { ModmailThreadClient } from '@/app/(communities)/communities/[slug]/settings/moderation/modmail/[threadId]/modmail-thread-client'
import type { Metadata } from 'next'
import { PathBreadcrumbs } from '@/components/shared/path-breadcrumbs'

interface PageProps {
  params: Promise<{ communitySlug: string; threadId: string }>
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const [{ communitySlug, threadId }, currentUser, t] = await Promise.all([
    params,
    getCurrentUser(),
    getTranslations(),
  ])
  // Notices link here with the community's id, so the title takes the name from the thread.
  const threadData = currentUser ? await getModmailThreadServer(communitySlug, threadId) : null
  return createNoIndexMetadata(
    threadData
      ? t('shared.pageTitle.modmailCommunity', { community: threadData.thread.community_name })
      : t('extracted.threadid.page.modmailThread_a7191508'),
  )
}

export default async function MemberModmailThreadPage({ params }: PageProps) {
  const { communitySlug, threadId } = await params
  const currentUser = await getCurrentUser()

  // (messages) layout handles the redirect to /login when not signed in
  if (!currentUser) notFound()

  const [t, threadData, messagesData] = await Promise.all([
    getTranslations(),
    getModmailThreadServer(communitySlug, threadId),
    getModmailThreadMessagesServer(communitySlug, threadId),
  ])

  if (!threadData) notFound()

  // Subject user is always isMod=false; any other authorized participant is a mod/staff
  const isMod = currentUser.id !== threadData.thread.subject_user_id

  return (
    <div className='space-y-4'>
      <PathBreadcrumbs title={t('extracted.threadid.page.modmailThread_a7191508')} />
      <PageHeader title={t('extracted.threadid.page.modmailThread_a7191508')} />
      <ModmailThreadClient
        communitySlug={communitySlug}
        thread={threadData.thread}
        initialMessages={messagesData?.results ?? []}
        initialHasMore={messagesData?.page_info.has_next_page ?? false}
        initialEndCursor={messagesData?.page_info.end_cursor ?? null}
        isMod={isMod}
      />
    </div>
  )
}
