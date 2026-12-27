import type { getTranslations } from '@/lib/i18n/get-translations'

type Translate = Awaited<ReturnType<typeof getTranslations>>

export function CommunityModerationSectionsNav({
  t,
  canManageCommunitySettings = true,
}: {
  t: Translate
  canManageCommunitySettings?: boolean
}) {
  const sections = [
    { id: 'moderation-queue', label: t('extracted.moderation.page.moderationQueue_50d92231') },
    ...(canManageCommunitySettings
      ? [
          { id: 'ai-agents', label: t('extracted.moderation.page.aiAgents_3d9e4348') },
          {
            id: 'automod',
            label: t('extracted.communities.communityModerationSections.automod_3f9a1c20'),
          },
          {
            id: 'community-settings',
            label: t('extracted.communities.communityModerationSections.settings_74a883a0'),
          },
          { id: 'bans', label: t('extracted.moderation.page.bans_4d5469c7') },
        ]
      : []),
    {
      id: 'modmail',
      label: t('extracted.communities.communityModerationSections.modmail_8c41d7e5'),
    },
  ]

  return (
    <nav aria-label={t('extracted.communities.communityModerationSections.sections_b27e3d90')}>
      <ul className='flex flex-wrap gap-2'>
        {sections.map(section => (
          <li key={section.id}>
            <a
              href={`#${section.id}`}
              className='inline-flex min-h-9 items-center rounded-md border px-3 text-sm font-medium hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
            >
              {section.label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  )
}
