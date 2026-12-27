import Link from 'next/link'
import { CommunityModerationAutomodSections } from './community-moderation-automod-sections'
import { CommunityModerationSectionsNav } from './community-moderation-sections-nav'
import { ModQueue } from '@/components/communities/mod-queue'
import { CommunityAgentPromptsPanel } from '@/components/communities/community-agent-prompts-panel'
import { CommunityAiAgentsPanel } from '@/components/communities/community-ai-agents-panel'
import { CommunityBansPanel } from '@/components/communities/community-bans-panel'
import { CommunityRaidModePanel } from '@/components/communities/community-raid-mode-panel'
import { CommunityPostTypeSettingsForm } from '@/components/communities/community-post-type-settings-form'
import { CommunityModeratorStatsPanel } from '@/components/communities/community-moderator-stats-panel'
import { CommunityOnboardingChecklist } from '@/components/communities/community-onboarding-checklist'
import { CommunityModeratorVacationPanel } from '@/components/communities/community-moderator-vacation-panel'
import { ModmailInbox } from '@/components/communities/modmail-inbox'
import type { ModerationReportSortParam } from '@/lib/api/client/reports'
import { getTranslations } from '@/lib/i18n/get-translations'
import type { Community } from '@/types/api-responses'
import type { CommunityModerationPanelData } from './community-moderation-data'

type Translate = Awaited<ReturnType<typeof getTranslations>>

export function CommunityModerationPanels({
  community,
  currentUserId,
  isStaff,
  canManageCommunitySettings,
  reportSort,
  activeTab,
  activeTabIsExplicit,
  panels,
  t,
}: {
  community: Community
  currentUserId: string
  isStaff: boolean
  canManageCommunitySettings: boolean
  reportSort: ModerationReportSortParam
  activeTab: 'reports' | 'posts' | 'escalated'
  activeTabIsExplicit: boolean
  panels: CommunityModerationPanelData
  t: Translate
}) {
  const hasRules = community.rules_markdown != null && community.rules_markdown.length > 0
  const automodConfigured = (panels.agentPrompts?.community_agent_prompts.length ?? 0) > 0
  const panelError = (label: string) => (
    <p className='rounded-md border border-destructive/20 bg-destructive/5 px-4 py-3 text-sm text-destructive'>
      {t('extracted.moderation.page.labelCouldNotBeLoadedPlease_4538b470', { label })}
    </p>
  )

  return (
    <div className='space-y-6'>
      <div>
        <h2
          className='text-2xl font-bold'
          data-pw='community-moderation-heading'
        >
          {t('extracted.moderation.page.moderationQueue_f04c9f4d')}
        </h2>
        <p className='text-sm text-muted-foreground'>
          {t('extracted.moderation.page.reviewPendingPostsAndCommunityScoped_e24e1836')}
        </p>
      </div>
      <CommunityModerationSectionsNav
        t={t}
        canManageCommunitySettings={canManageCommunitySettings}
      />
      {canManageCommunitySettings && panels.personalEvalsEnabled && (
        <Link
          className='underline'
          href={`/communities/${community.slug}/settings/moderation/evals`}
        >
          {t('evals.heading')}
        </Link>
      )}
      <section
        id='moderation-queue'
        className='scroll-mt-4'
      >
        {panels.pendingPosts && panels.pendingReports ? (
          <ModQueue
            data={panels.pendingPosts}
            reportsData={panels.pendingReports}
            communitySlug={community.slug}
            currentUserId={currentUserId}
            isStaff={isStaff}
            canRemoveReportedComments={canManageCommunitySettings}
            reportSort={reportSort}
            activeTab={activeTab}
            activeTabIsExplicit={activeTabIsExplicit}
          />
        ) : (
          panelError(t('extracted.moderation.page.moderationQueue_50d92231'))
        )}
      </section>
      {canManageCommunitySettings && (
        <CommunityOnboardingChecklist
          key={`onboarding:${community.slug}`}
          communitySlug={community.slug}
          hasRules={hasRules}
          automodConfigured={automodConfigured}
        />
      )}
      {panels.myVacation !== null && panels.myVacation !== undefined && (
        <CommunityModeratorVacationPanel
          communitySlug={community.slug}
          initialVacation={panels.myVacation.vacation}
          initialSuppressCommunityDigestsWhileOnVacation={
            panels.myVacation.should_suppress_community_digests_while_on_vacation
          }
        />
      )}
      {canManageCommunitySettings && (
        <>
          <div
            id='ai-agents'
            className='scroll-mt-4 space-y-6'
          >
            {panels.aiAgents ? (
              <CommunityAiAgentsPanel
                agents={panels.aiAgents.community_ai_agents}
                communitySlug={community.slug}
              />
            ) : (
              panelError(t('extracted.moderation.page.aiAgents_3d9e4348'))
            )}
            {panels.agentPrompts ? (
              <CommunityAgentPromptsPanel
                key={`prompts:${community.slug}`}
                pageInfo={panels.agentPrompts.page_info}
                prompts={panels.agentPrompts.community_agent_prompts}
                communitySlug={community.slug}
              />
            ) : (
              panelError(t('extracted.moderation.page.agentPrompts_b17006d4'))
            )}
          </div>
          <CommunityModerationAutomodSections
            community={community}
            panels={panels}
            panelError={panelError}
            t={t}
          />
          <div
            id='community-settings'
            className='scroll-mt-4 space-y-6'
          >
            <CommunityPostTypeSettingsForm
              key={`post-types:${community.slug}:${community.should_allow_review_posts}:${community.should_allow_experience_posts}`}
              community={community}
            />
            {panels.restrictions ? (
              <CommunityRaidModePanel
                key={`raid-mode:${community.slug}:${panels.restrictions.results.map(result => result.id).join('-')}`}
                community={community}
                initialData={panels.restrictions}
              />
            ) : (
              panelError(t('extracted.moderation.page.raidMode_d21c8747'))
            )}
          </div>
          <div
            id='bans'
            className='scroll-mt-4'
          >
            {panels.bans ? (
              <CommunityBansPanel
                community={community}
                initialData={panels.bans}
              />
            ) : (
              panelError(t('extracted.moderation.page.bans_4d5469c7'))
            )}
          </div>
        </>
      )}
      <div
        id='modmail'
        className='scroll-mt-4'
      >
        <ModmailInbox
          key={`modmail:${community.slug}`}
          communitySlug={community.slug}
          initialData={panels.modmailInbox}
        />
      </div>
      {panels.moderatorStats && (
        <CommunityModeratorStatsPanel
          key={`stats:${community.slug}`}
          communitySlug={community.slug}
          initialData={panels.moderatorStats}
        />
      )}
    </div>
  )
}
