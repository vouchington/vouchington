import { PersonalEvals } from '@/components/communities/personal-evals'
import { CommunityClassifierSlotPanel } from '@/components/communities/community-classifier-slot-panel'
import type { ReactNode } from 'react'
import { CommunityAgentPromptHistory } from '@/components/communities/community-agent-prompt-history'
import { CommunityAutomodActionForm } from '@/components/communities/community-automod-action-form'
import { CommunityAutomodFlagsPanel } from '@/components/communities/community-automod-flags-panel'
import { CommunityAutomodReviewPanel } from '@/components/communities/community-automod-review-panel'
import type { getTranslations } from '@/lib/i18n/get-translations'
import type { Community } from '@/types/api-responses'
import type { CommunityModerationPanelData } from './community-moderation-data'

type Translate = Awaited<ReturnType<typeof getTranslations>>

export function CommunityModerationAutomodSections({
  community,
  panels,
  panelError,
  t,
}: {
  community: Community
  panels: CommunityModerationPanelData
  panelError: (label: string) => ReactNode
  t: Translate
}) {
  const { agentPromptHistory, automodActions, automodFlags } = panels

  return (
    <div
      id='automod'
      className='scroll-mt-4 space-y-6'
    >
      {panels.classifierSlot === undefined &&
        panelError(t('extracted.communities.classifierSlot.title'))}
      {panels.classifierSlot && (
        <CommunityClassifierSlotPanel
          key={community.slug}
          slug={community.slug}
          slot={panels.classifierSlot}
        />
      )}
      {panels.personalEvalsEnabled && panels.classifierSlot && (
        <PersonalEvals
          key={`eval:${community.slug}`}
          slug={community.slug}
        />
      )}
      <CommunityAutomodActionForm
        key={`automod-action:${community.slug}:${community.automod_action}`}
        community={community}
      />
      {agentPromptHistory ? (
        <CommunityAgentPromptHistory
          key={`prompt-history:${community.slug}:${agentPromptHistory.entries[0]?.id ?? 'empty'}`}
          initialEntries={agentPromptHistory.entries}
          initialNextCursor={agentPromptHistory.next_cursor}
          communitySlug={community.slug}
        />
      ) : (
        panelError(t('extracted.moderation.page.agentPromptHistory_2eaa44fa'))
      )}
      {automodActions ? (
        <CommunityAutomodReviewPanel
          actions={automodActions.automod_actions}
          communitySlug={community.slug}
          stats={automodActions.stats}
        />
      ) : (
        panelError(t('extracted.moderation.page.automodReview_207675c0'))
      )}
      {automodFlags ? (
        <CommunityAutomodFlagsPanel
          entries={automodFlags.entries}
          communitySlug={community.slug}
        />
      ) : (
        panelError(t('extracted.communities.communityAutomodFlagsPanel.automodFlags_b5fc56db'))
      )}
    </div>
  )
}
