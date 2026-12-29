'use client'

import { useUiLocale } from '@/lib/i18n/ui-locale-context'
import { Shield } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { ScoreVote } from '@/components/votes/score-vote'
import { formatPercent, formatUtcDateTime } from '@ts-shared/utils/format'
import { clearAgentModerationVote, submitAgentModerationVote } from '@/lib/api/client/elections'
import type { AgentModeration, AgentModerationElection, AgentModerationVote } from '@/types/agents'
import { useDidHydrate } from '@/hooks/use-did-hydrate'
import { useTranslations } from '@/lib/i18n/use-translations'

interface AdminModerationButtonProps {
  moderations: AgentModeration[]
  elections?: Record<string, AgentModerationElection>
  electionVotes?: Record<string, AgentModerationVote>
}

export default function AdminModerationButton({
  moderations,
  elections,
  electionVotes,
}: AdminModerationButtonProps) {
  const uiLocale = useUiLocale()
  const t = useTranslations()
  const didHydrate = useDidHydrate()
  const hasFlagged = moderations.some(m => m.is_flagged)

  return (
    <Dialog>
      <DialogTrigger asChild>
        {hasFlagged ? (
          <Button
            disabled={!didHydrate}
            type='button'
            variant='ghost'
            className='h-auto min-h-[44px] w-auto px-2 text-xs text-destructive hover:underline'
            data-pw='admin-moderation-flagged-trigger'
          >
            <Shield className='h-3 w-3' />
            {t('shared.aiModeration.flagged')}
          </Button>
        ) : (
          <Button
            disabled={!didHydrate}
            type='button'
            variant='ghost'
            className='h-auto min-h-[44px] w-auto px-2 text-xs text-muted-foreground hover:underline'
            data-pw='admin-moderation-trigger'
          >
            <Shield className='h-3 w-3' />
            {t('extracted.communities.communityNav.moderation_126d4415')}
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className='max-w-2xl'>
        <DialogHeader>
          <DialogTitle data-pw='moderation-results-title'>
            {t('extracted.admin.adminModerationButton.moderationResults_64be347a')}
          </DialogTitle>
          <DialogDescription className='sr-only'>
            {t('extracted.admin.adminModerationButton.viewModerationResultsAndVoteOn_16433172')}
          </DialogDescription>
        </DialogHeader>
        <div className='space-y-3 overflow-auto max-h-96'>
          {moderations.length === 0 ? (
            <p className='text-sm text-muted-foreground'>
              {t('extracted.admin.adminModerationButton.noModerationResults_06b3b075')}
            </p>
          ) : (
            moderations.map(m => {
              const election = elections?.[m.id]
              return (
                <div
                  key={`${m.input_sha256}-${m.prompt_id}`}
                  className={`rounded border p-3 text-sm ${m.is_flagged ? 'border-destructive/50 bg-destructive/5' : 'border-border'}`}
                >
                  <div className='flex items-center justify-between gap-2 mb-1'>
                    <span className='font-medium'>
                      {m.moderator_slug ??
                        t(
                          'extracted.moderationAnalytics.moderationTransparencyPanel.automatedModeration_0b1d4f1f',
                        )}
                    </span>
                    <span
                      className={`text-xs font-semibold ${m.is_flagged ? 'text-destructive' : 'text-green-700 dark:text-green-400'}`}
                    >
                      {m.is_flagged
                        ? t('shared.aiModeration.flagged')
                        : t('shared.aiModeration.passed')}
                    </span>
                  </div>
                  {hasConfidenceMetadata(m.results) ? (
                    <p
                      className='mt-1 text-xs text-muted-foreground'
                      data-pw='moderation-confidence'
                    >
                      {t(
                        'extracted.admin.adminModerationButton.confidenceConfidencescoreVsThresholdConfidencethreshold_19d5ea3a',
                        {
                          confidenceScore: formatPercent(m.results.confidence_score),
                          confidenceThreshold: formatPercent(m.results.confidence_threshold),
                        },
                      )}
                      {m.results.detector ? (
                        <>
                          {' '}
                          {t('extracted.admin.adminModerationButton.viaDetector_936b0aaf', {
                            detector: m.results.detector,
                          })}
                        </>
                      ) : (
                        ''
                      )}
                    </p>
                  ) : null}
                  {election ? (
                    <div className='mt-2'>
                      <ScoreVote
                        entityType='agent_moderation'
                        electionId={election.id}
                        countUp={election.votes_count_up ?? 0}
                        countDown={election.votes_count_down ?? 0}
                        existingVoteChoice={
                          electionVotes?.[m.id]?.choice as
                            | import('@/lib/api/client/elections').ModerationChoice
                            | undefined
                        }
                        policy='moderation'
                        submitVote={(id, choice) =>
                          submitAgentModerationVote(
                            id,
                            choice as import('@/lib/api/client/elections').ModerationChoice,
                          )
                        }
                        clearVote={clearAgentModerationVote}
                        allowOfficialAccounts
                      />
                    </div>
                  ) : null}
                  <p className='text-xs text-muted-foreground mt-1'>
                    {formatUtcDateTime(m.created_at, uiLocale)}
                  </p>
                </div>
              )
            })
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}

function hasConfidenceMetadata(
  results: AdminModerationButtonProps['moderations'][number]['results'],
): results is AdminModerationButtonProps['moderations'][number]['results'] & {
  confidence_score: number
  confidence_threshold: number
} {
  return Number.isFinite(results.confidence_score) && Number.isFinite(results.confidence_threshold)
}
