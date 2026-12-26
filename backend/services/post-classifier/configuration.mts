import { resolveDecisionModel } from '@modules/model-providers/prompt-model'
import { createHash } from 'node:crypto'
import { write, type QueryExecutor } from '@data-stores/psql'
import sql from 'sql-template-strings'
import {
  POST_CLASSIFIER_ACTION_POLICY_REVISION,
  POST_CLASSIFIER_LABELS,
  POST_CLASSIFIER_PROMPT,
  POST_CLASSIFIER_REMOTE_QUESTIONS,
} from '@voucha/types/entities/post-classifier'
import { isBaselineModeratorSlug } from '@voucha/types/entities/moderator-configs'
import {
  getCurrentPostClassifierActorId,
  getCurrentPostClassifierLabelToggles,
  getCurrentPostClassifierRemoteRows,
  type CurrentPostClassifierRemoteRow,
} from './configuration-data.mts'

function checkedRemoteRows(
  requestedTopicSlugs: readonly string[],
  rows: CurrentPostClassifierRemoteRow[],
): Map<string, CurrentPostClassifierRemoteRow> {
  const bySlug = new Map(rows.map(row => [row.topic_slug, row]))
  if (rows.length !== requestedTopicSlugs.length || bySlug.size !== requestedTopicSlugs.length) {
    throw new Error('post classifier candidate or threshold is missing or duplicated')
  }
  const first = rows[0]!
  if (first.prompt !== POST_CLASSIFIER_PROMPT) {
    throw new Error('post classifier active prompt does not match the fixed catalog')
  }
  if (
    rows.some(
      row =>
        row.classifier_id !== first.classifier_id ||
        row.prompt_version_id !== first.prompt_version_id ||
        row.prompt !== first.prompt ||
        row.model_class !== first.model_class ||
        row.model_version !== first.model_version,
    )
  ) {
    throw new Error('post classifier prompt changed while resolving candidates')
  }
  return bySlug
}

export async function resolvePostClassifierConfiguration(
  communityId: string | null,
  options: { query?: QueryExecutor } = {},
) {
  const toggles = await getCurrentPostClassifierLabelToggles(communityId, options.query)
  const toggleBySlug = new Map(toggles.map(row => [row.slug, row]))
  const enabledLabels = POST_CLASSIFIER_LABELS.flatMap(label => {
    const toggle = toggleBySlug.get(label.slug)
    const enabled = isBaselineModeratorSlug(label.slug)
      ? toggle?.disabled_at === null || !toggle
      : toggle?.enabled_at != null && toggle.disabled_at === null
    return enabled ? [{ slug: label.slug, kind: label.kind }] : []
  })
  if (enabledLabels.length === 0) return null

  const actorId = await getCurrentPostClassifierActorId(options.query)
  const remoteSlugs = new Set<string>(enabledLabels.map(label => label.slug))
  const remoteQuestions = POST_CLASSIFIER_REMOTE_QUESTIONS.filter(question =>
    remoteSlugs.has(question.logicalSlug),
  )
  if (remoteQuestions.length === 0) throw new Error('post classifier has no enabled questions')
  const rows = await getCurrentPostClassifierRemoteRows(
    remoteQuestions.map(question => question.topicSlug),
    options.query,
  )
  const bySlug = checkedRemoteRows(
    remoteQuestions.map(question => question.topicSlug),
    rows,
  )
  const first = rows[0]!
  const remote = {
    classifierId: first.classifier_id,
    promptVersionId: first.prompt_version_id,
    prompt: first.prompt,
    ...resolveDecisionModel(first.model_class, first.model_version),
    questions: remoteQuestions.map(question => {
      const row = bySlug.get(question.topicSlug)!
      return {
        logicalSlug: question.logicalSlug,
        questionId: question.questionId,
        question: question.question,
        topicSlug: question.topicSlug,
        topicId: row.topic_id,
        candidateId: row.candidate_id,
        thresholdId: row.threshold_id,
        lower: row.lower,
        upper: row.upper,
      }
    }),
  }
  const configuration = {
    revision: 1,
    actorId,
    actionPolicyRevision: POST_CLASSIFIER_ACTION_POLICY_REVISION,
    enabledLabels,
    remote,
  }
  const query = options.query ?? write
  const canonicalize = (execute: QueryExecutor) =>
    execute<{ configuration_json: string }>(sql`
    /* canonicalizePostClassifierConfiguration */
    SELECT ${JSON.stringify(configuration)}::jsonb::text AS configuration_json
  `)
  const result = await canonicalize(query)
  const configurationJson = result.rows[0]!.configuration_json
  const configurationSha256 = createHash('sha256').update(configurationJson).digest()
  return { configuration, configurationJson, configurationSha256 }
}
