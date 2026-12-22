import { CommunityRoster } from './community-roster'
import type { loadStreamingRoster } from './load-community-role-members'
import { getTranslations } from '@/lib/i18n/get-translations'
import { formatNumber, type NumberFormatLocale } from '@ts-shared/utils/format'
import { SequentialAsideSuspense } from '@/components/asides/sequential-aside-suspense'
import { CommunityAboutCopy } from '@/components/communities/community-about-copy'
interface AsideProps {
  community: {
    markdown?: string | null
    default_language?: string | null
    lingua_rs_detected_language?: string | null
  }
  community_metrics?: { member_count: number; post_count: number } | null
  slug: string
  roster?: ReturnType<typeof loadStreamingRoster>
  hasPendingApplication: boolean
  uiLocale: NumberFormatLocale
}

export async function CommunityAside({
  community,
  community_metrics,
  slug,
  roster,
  hasPendingApplication,
  uiLocale,
}: AsideProps) {
  const t = await getTranslations()
  return (
    <div className='space-y-4'>
      <div
        className='rounded-md border bg-card p-4'
        data-pw='community-about-aside'
      >
        <h2 className='mb-3 text-sm font-semibold uppercase tracking-wide text-muted-foreground'>
          {t('extracted.slug.layout.about_4efca0d1')}
        </h2>
        <CommunityAboutCopy
          markdown={community.markdown}
          defaultLanguage={community.default_language}
          detectedLanguage={community.lingua_rs_detected_language}
          className='text-sm'
          emptyClassName='text-sm text-muted-foreground'
          emptyLabel={t('extracted.slug.layout.noDescriptionYet_6d962a3d')}
        />
        {community_metrics && (
          <div className='mt-4 space-y-1 text-sm'>
            <div className='flex justify-between'>
              <span className='text-muted-foreground'>
                {t('extracted.slug.layout.members_1044a4c0')}
              </span>
              <span className='font-medium'>
                {formatNumber(community_metrics.member_count, uiLocale)}
              </span>
            </div>
            <div className='flex justify-between'>
              <span className='text-muted-foreground'>
                {t('extracted.slug.layout.posts_a80811cf')}
              </span>
              <span className='font-medium'>
                {formatNumber(community_metrics.post_count, uiLocale)}
              </span>
            </div>
          </div>
        )}
      </div>
      {!hasPendingApplication && (
        <SequentialAsideSuspense showSkeleton={!roster}>
          <CommunityRoster
            slug={slug}
            request={roster}
          />
        </SequentialAsideSuspense>
      )}
    </div>
  )
}
