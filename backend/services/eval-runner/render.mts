import {
  type ClassifierExternalContentPart,
  type ClassifierSafeText,
  classifierStructuralText,
  isClassifierChoiceKey,
  joinClassifierSafeText,
  renderClassifierCandidateQuestion,
  renderClassifierChoiceQuestion,
  sanitizeClassifierExternalContentParts,
} from '@agents/classifiers/safe-content'
import type { ClassifierEvalPrimitive } from '@services/evals/admission-classifiers'
import {
  POST_CLASSIFIER_PROMPT,
  POST_CLASSIFIER_POLICY_PROMPT,
} from '@voucha/types/entities/post-classifier'
import { communityRuleQuestionTemplate } from '@voucha/types/entities/community-moderation-classifier'
import type { getEvalCaseForRun } from '@services/evals/case-reads'
import { resolveScoreCriteria } from './classifier-schemas.mts'

export type EvalSnapshot = Pick<
  Awaited<ReturnType<typeof getEvalCaseForRun>>,
  'id' | 'grader_kind' | 'input_snapshot' | 'candidate_snapshot' | 'expected_labels'
>

/** Both transports score the same frozen subject and ordered predicates. */
export async function renderEvalClassifier(
  prompt: string,
  snapshot: EvalSnapshot,
  communityPrompt: boolean,
  primitive: ClassifierEvalPrimitive = 'noul',
): Promise<{
  external: ClassifierSafeText
  questions: ClassifierSafeText[]
  policy: string | null
}> {
  const { candidate_snapshot: candidates, input_snapshot: subject } = snapshot
  const placeholders = prompt.split('{{candidate}}').length - 1
  if (
    !prompt.trim() ||
    placeholders > 1 ||
    (placeholders && !candidates.length) ||
    (primitive === 'choice' && (placeholders || !candidates.length))
  ) {
    throw new TypeError('Invalid classifier questions')
  }
  if (candidates.length > 400) throw new RangeError('Too many Decisions questions')
  const keys = new Set<string>()
  for (const candidate of candidates) {
    const { key, title, body } = candidate
    if (
      !isClassifierChoiceKey(key) ||
      (primitive === 'choice' && key === 'none') ||
      keys.has(key) ||
      !(title.trim() || body.trim())
    ) {
      throw new TypeError('Invalid frozen classifier candidate')
    }
    if (primitive === 'score') resolveScoreCriteria(candidate)
    keys.add(key)
  }
  const extra = (subject.moderation_texts ?? []).map(content => ({ content }))
  if (primitive === 'choice') {
    const incomingParts = [
      { content: subject.title, isTitle: true },
      { content: subject.body, isRssHtml: Boolean(subject.rss_media_type) },
      ...(communityPrompt ? extra : []),
    ].filter(part => part.content)
    const [incomingContent, ...candidateContents] = await Promise.all([
      sanitizeClassifierExternalContentParts(
        incomingParts,
        '\n\n',
        subject.rss_media_type
          ? { source: 'rss_feed', contentType: subject.rss_media_type }
          : { source: 'post', contentType: 'user_post' },
      ),
      ...candidates.map(({ title, body }) => {
        const parts: ClassifierExternalContentPart[] = [
          ...(title.trim() ? [{ content: title, isTitle: true }] : []),
          ...(body.trim() ? [{ content: body, isRssHtml: Boolean(subject.rss_media_type) }] : []),
        ]
        return sanitizeClassifierExternalContentParts(
          parts,
          '\n',
          subject.rss_media_type
            ? { source: 'rss_feed', contentType: subject.rss_media_type }
            : { source: 'post', contentType: 'candidate' },
        )
      }),
    ])
    const incomingBlock = joinClassifierSafeText(
      [classifierStructuralText('Incoming content\n'), incomingContent!],
      '',
    )
    const candidateBlocks = candidates.map(({ key }, index) =>
      joinClassifierSafeText(
        [classifierStructuralText(`Candidate key: ${key}\n`), candidateContents[index]!],
        '',
      ),
    )
    return {
      external: joinClassifierSafeText([incomingBlock, ...candidateBlocks], '\n\n---\n\n'),
      questions: [renderClassifierChoiceQuestion(prompt)],
      policy: null,
    }
  }
  const external =
    placeholders || subject.rss_media_type
      ? await sanitizeClassifierExternalContentParts(
          [
            { content: subject.title, isTitle: true },
            { content: subject.body, isRssHtml: Boolean(subject.rss_media_type) },
            ...(communityPrompt ? extra : []),
          ].filter(part => part.content),
          '\n\n',
          subject.rss_media_type
            ? { source: 'rss_feed', contentType: subject.rss_media_type }
            : { source: 'post', contentType: 'user_post' },
        )
      : await sanitizeClassifierExternalContentParts(
          [
            { content: `Title: ${subject.title}`, isTitle: true },
            { content: `Content:\n${subject.body}` },
            ...extra,
          ],
          '\n\n',
          { source: 'post', contentType: 'moderation-content' },
        )
  // A fixed classifier's frozen question is a predicate, not part of the subject.
  // Use the same candidate-name sanitizer for moderator text as for a template substitution.
  const questions = await Promise.all(
    candidates.map(({ title, body, ruleQuestion }) =>
      placeholders
        ? renderClassifierCandidateQuestion(
            communityPrompt
              ? communityRuleQuestionTemplate(ruleQuestion ?? 'breaks', prompt)
              : prompt,
            communityPrompt ? body.trim() || title : title.trim() || body,
          )
        : renderClassifierCandidateQuestion('{{candidate}}', body.trim() || title),
    ),
  )
  if (questions.some(question => !question.trim())) throw new TypeError('Empty classifier question')

  // The stored post version includes its question catalog for versioning. The
  // live classifier sends only the policy alongside the selected predicates.
  const policy = prompt === POST_CLASSIFIER_PROMPT ? POST_CLASSIFIER_POLICY_PROMPT : prompt
  return { external, questions, policy: placeholders ? null : policy }
}
