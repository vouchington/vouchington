import * as Sentry from '@sentry/nextjs'
import {
  getCommunityAgentPromptHistory,
  getCommunityAgentPrompts,
  getCommunityAiAgents,
  getCommunityAutomodRecentActions,
  getCommunityBans,
  getCommunityClassifierSlot,
  getCommunityModeratorStats,
  getCommunityPendingModerationReports,
  getCommunityPendingPosts,
  getCommunityRestrictions,
  getMyModeratorVacation,
} from '@/lib/api/server'
import { getModmailInboxServer } from '@/lib/api/server/modmail'
import type { ModerationReportSortParam } from '@/lib/api/client/reports'

export async function loadCommunityModerationPanels(
  slug: string,
  reportSort: ModerationReportSortParam,
  {
    canManageCommunitySettings = true,
    canManageOwnVacation = true,
  }: { canManageCommunitySettings?: boolean; canManageOwnVacation?: boolean } = {},
) {
  const [
    [pendingPostsResult, pendingReportsResult, moderatorStatsResult, modmailInboxResult],
    settingsResults,
    myVacationResult,
  ] = await Promise.all([
    Promise.allSettled([
      getCommunityPendingPosts(slug),
      getCommunityPendingModerationReports(slug, { searchParams: { sort: reportSort } }),
      getCommunityModeratorStats(slug),
      getModmailInboxServer(slug),
    ]),
    canManageCommunitySettings
      ? Promise.allSettled([
          getCommunityClassifierSlot(slug),
          getCommunityAiAgents(slug),
          getCommunityAutomodRecentActions(slug, { searchParams: { window: '48h', limit: 10 } }),
          getCommunityAgentPrompts(slug),
          getCommunityAgentPromptHistory(slug),
          getCommunityBans(slug),
          getCommunityRestrictions(slug),
        ])
      : Promise.resolve(null),
    canManageOwnVacation
      ? Promise.allSettled([getMyModeratorVacation(slug)]).then(([result]) => result)
      : Promise.resolve(null),
  ])

  const classifierSlotResult = settingsResults?.[0] ?? null
  const aiAgentsResult = settingsResults?.[1] ?? null
  const automodActionsResult = settingsResults?.[2] ?? null
  const agentPromptsResult = settingsResults?.[3] ?? null
  const agentPromptHistoryResult = settingsResults?.[4] ?? null
  const bansResult = settingsResults?.[5] ?? null
  const restrictionsResult = settingsResults?.[6] ?? null

  const aiAgents = aiAgentsResult?.status === 'fulfilled' ? aiAgentsResult.value : null
  const automodActions =
    automodActionsResult?.status === 'fulfilled' ? automodActionsResult.value : null
  const pendingPosts = pendingPostsResult.status === 'fulfilled' ? pendingPostsResult.value : null
  const pendingReports =
    pendingReportsResult.status === 'fulfilled' ? pendingReportsResult.value : null
  const agentPrompts = agentPromptsResult?.status === 'fulfilled' ? agentPromptsResult.value : null
  const agentPromptHistory =
    agentPromptHistoryResult?.status === 'fulfilled' ? agentPromptHistoryResult.value : null
  const bans = bansResult?.status === 'fulfilled' ? bansResult.value : null
  const restrictions = restrictionsResult?.status === 'fulfilled' ? restrictionsResult.value : null
  const moderatorStats =
    moderatorStatsResult.status === 'fulfilled' ? moderatorStatsResult.value : null
  const myVacation = myVacationResult?.status === 'fulfilled' ? myVacationResult.value : null
  const modmailInbox = modmailInboxResult.status === 'fulfilled' ? modmailInboxResult.value : null

  for (const [name, result] of Object.entries({
    classifierSlot: classifierSlotResult,
    aiAgents: aiAgentsResult,
    automodActions: automodActionsResult,
    pendingPosts: pendingPostsResult,
    pendingReports: pendingReportsResult,
    agentPrompts: agentPromptsResult,
    agentPromptHistory: agentPromptHistoryResult,
    bans: bansResult,
    restrictions: restrictionsResult,
    moderatorStats: moderatorStatsResult,
    myVacation: myVacationResult,
    modmailInbox: modmailInboxResult,
  })) {
    if (result?.status === 'rejected') {
      Sentry.captureException(result.reason, { tags: { panel: name } })
    }
  }

  return {
    personalEvalsEnabled:
      classifierSlotResult?.status === 'fulfilled' &&
      classifierSlotResult.value.personal_evals_enabled === true,
    classifierSlot:
      classifierSlotResult?.status === 'fulfilled'
        ? classifierSlotResult.value.classifier_slot
        : undefined,
    aiAgents,
    automodActions,
    pendingPosts,
    pendingReports,
    agentPrompts,
    agentPromptHistory,
    bans,
    restrictions,
    moderatorStats,
    myVacation,
    modmailInbox,
  }
}

export type CommunityModerationPanelData = Awaited<ReturnType<typeof loadCommunityModerationPanels>>
