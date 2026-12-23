import type { Metadata } from 'next'
import { createNoIndexMetadata } from '@/lib/seo/metadata'
import { getTranslations } from '@/lib/i18n/get-translations'
import { notFound } from 'next/navigation'
import { requireCurrentUser } from '@/lib/auth/require-current-user'
import {
  getCopyrightNoticeServer,
  getCopyrightParticipantNoticeServer,
} from '@/lib/api/server/copyright-notices'
import { CopyrightEuNoticeDetail } from '@/components/copyright/copyright-eu-notice-detail'
import { PageWithAside } from '@/components/page-with-aside'
import { getResolvedUiLocale } from '@/lib/i18n/get-resolved-ui-locale'
import { CopyrightNoticeDetailView } from '@/components/copyright/copyright-notice-detail'
export const dynamic = 'force-dynamic'
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations()
  return createNoIndexMetadata(t('copyright.pageTitle.case'))
}
export default async function CopyrightNoticePage({ params }: { params: Promise<{ id: string }> }) {
  await requireCurrentUser()
  const { id } = await params
  const [uiLocale, t, participant] = await Promise.all([
    getResolvedUiLocale(),
    getTranslations(),
    getCopyrightParticipantNoticeServer(id),
  ])
  if (participant?.jurisdiction === 'eu_dsa') {
    return (
      <PageWithAside>
        <div className='max-w-3xl'>
          <CopyrightEuNoticeDetail
            notice={participant}
            t={t}
            uiLocale={uiLocale}
          />
        </div>
      </PageWithAside>
    )
  }
  const notice = await getCopyrightNoticeServer(id)
  if (!notice) notFound()
  // The participant read model carries the timeline for the viewer's role (staff: the full one).
  const visibleNotice = participant ? { ...notice, timeline: participant.timeline } : notice
  return (
    <div className='max-w-3xl'>
      <CopyrightNoticeDetailView
        notice={visibleNotice}
        t={t}
        uiLocale={uiLocale}
        statements={participant?.statements ?? []}
        responseEligibility={
          participant
            ? {
                viewer_role: participant.viewer_role,
                respondable_target_ids: participant.respondable_target_ids,
              }
            : null
        }
      />
    </div>
  )
}
