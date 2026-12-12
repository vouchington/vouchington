import { createHash } from 'node:crypto'
import { write, type QueryExecutor } from '@data-stores/psql'
import type { ModelSelection } from '@modules/model-providers/types'
import { getActiveAgentPrompt } from '@services/classifiers/agent-prompt'
import type { ResolvedClassifierRun } from '@services/classifier-runs'
import { getAutotaggerAgentSystemUserId } from '@services/users/system-users'
import { AUTOTAGGER_AGENT_SLUG } from '@voucha/types/entities/autotagger-agent'
import sql from 'sql-template-strings'
import { getAutotaggerPaidLimitsFields } from '../limits-config.mts'

/** The immutable prompt id and concrete model identify the instructions used on every turn. */
export type AutotaggerAgentRunConfiguration = {
  revision: 1
  actorId: string
  classifierId: string
  promptVersionId: string
  selection: ModelSelection
}

/**
 * Null only when the operator kill switch (shared with the first stage) is off, which is a
 * deliberate "no work". A missing seeded classifier or system actor throws instead, so the subject
 * stays eligible for the sweep.
 */
export async function resolveAutotaggerAgentRunConfiguration(
  query: QueryExecutor = write,
): Promise<ResolvedClassifierRun<AutotaggerAgentRunConfiguration> | null> {
  if (!getAutotaggerPaidLimitsFields().enabled) return null
  const { classifierId, promptVersionId, prompt, selection } = await getActiveAgentPrompt(
    AUTOTAGGER_AGENT_SLUG,
    query,
  )
  const actorId = await getAutotaggerAgentSystemUserId()
  const configuration: AutotaggerAgentRunConfiguration = {
    revision: 1,
    actorId,
    classifierId,
    promptVersionId,
    selection,
  }
  const { rows } = await query<{ configuration_json: string }>(sql`
    /* canonicalizeAutotaggerAgentRunConfiguration */
    SELECT ${JSON.stringify(configuration)}::jsonb::text AS configuration_json
  `)
  const configurationJson = rows[0]!.configuration_json
  return {
    configuration,
    configurationJson,
    configurationSha256: createHash('sha256').update(configurationJson).digest(),
    actorId,
    remote: null,
    agent: {
      candidateKind: 'topic',
      promptVersionId,
      prompt,
      resolvedProvider: selection.provider,
      resolvedModel: selection.model,
    },
  }
}
