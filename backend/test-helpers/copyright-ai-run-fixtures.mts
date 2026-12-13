import sql from 'sql-template-strings'
import { read, write } from '@data-stores/psql'
import {
  createCopyrightAppeal,
  createCopyrightCounterNotice,
  createCopyrightFormIntake,
} from '../services/copyright-notices/index.mts'
import {
  createTestUser,
  insertTestImage,
  insertTestPost,
  insertTestPostImage,
} from '@voucha/test-helpers'
import { getCopyrightNoticePrivateAggregate } from './services/copyright-notices/private-aggregate.mts'

export const COPYRIGHT_AI_RUN_TABLES = {
  appeal: 'copyright_notice_appeal_recommendation_runs',
  guidance: 'copyright_notice_submission_guidance_runs',
  email: 'copyright_notice_email_intake_recommendation_runs',
} as const

/** One case carrying an appeal and a counter-notice, the two subjects of per-submission AI runs. */
export async function createCopyrightCaseWithAiRunSubjects() {
  const [claimant, poster] = await Promise.all([createTestUser(), createTestUser()])
  const postId = await insertTestPost({
    title: `ai run ${crypto.randomUUID()}`,
    slug: `ai-run-${crypto.randomUUID()}`,
    createdById: poster.id,
    markdown: 'image',
  })
  const imageId = await insertTestImage(poster.id)
  await insertTestPostImage({ postId, imageId })
  const claimantEmail = `claimant-${crypto.randomUUID()}@example.test`
  const { intake } = await createCopyrightFormIntake({
    currentUser: claimant,
    requesterIdentity: `user:${claimant.id}`,
    idempotencyKey: crypto.randomUUID(),
    request: {
      jurisdiction: 'us_dmca',
      claimantDisplayName: 'Claimant',
      claimantContact: claimantEmail,
      claimantEmail,
      workDescription: 'A photograph',
      goodFaithBelief: true,
      accuracyAuthorityUnderPenaltyOfPerjury: true,
      electronicSignature: 'Claimant',
      claimantTargets: [
        {
          surfaceKind: 'post-image',
          postId,
          imageId,
          hostedUseUrl: `https://voucha.ai/posts/${postId}`,
        },
      ],
    },
  })
  const noticeId = intake.copyright_notice_id
  const targetId = (await getCopyrightNoticePrivateAggregate(noticeId))?.targets[0]?.id
  if (!targetId) throw new Error('copyright target missing')
  const appeal = await createCopyrightAppeal(poster, noticeId, crypto.randomUUID(), {
    reason: 'I created this image.',
    targetIds: [targetId],
  })
  const counterNotice = await createCopyrightCounterNotice(poster, noticeId, crypto.randomUUID(), {
    name: 'Poster Name',
    address: '742 Test Terrace',
    telephone: '+1 (555) 010-0100',
    consentToFederalJurisdiction: true,
    consentToServiceOfProcess: true,
    goodFaithMisidentificationUnderPenaltyOfPerjury: true,
    electronicSignature: 'Poster Name',
    targetIds: [targetId],
  })
  return {
    noticeId,
    appealSubmissionId: appeal.submission.id,
    counterNoticeSubmissionId: counterNotice.submission.id,
  }
}

type RunTable = (typeof COPYRIGHT_AI_RUN_TABLES)[keyof typeof COPYRIGHT_AI_RUN_TABLES]

export async function readTestCopyrightAiRun(table: RunTable, runId: string) {
  const { rows } = await read<{ status: string; completed: boolean; has_result: boolean }>(
    table === COPYRIGHT_AI_RUN_TABLES.appeal
      ? `/* readTestCopyrightAiRun */ SELECT status, completed_at IS NOT NULL AS completed,
          copyright_notice_appeal_recommendation_id IS NOT NULL AS has_result FROM copyright_notice_appeal_recommendation_runs WHERE id = $1`
      : table === COPYRIGHT_AI_RUN_TABLES.guidance
        ? `/* readTestCopyrightAiRun */ SELECT status, completed_at IS NOT NULL AS completed,
          copyright_notice_submission_guidance_id IS NOT NULL AS has_result FROM copyright_notice_submission_guidance_runs WHERE id = $1`
        : `/* readTestCopyrightAiRun */ SELECT status, completed_at IS NOT NULL AS completed,
          copyright_notice_email_intake_recommendation_id IS NOT NULL AS has_result FROM copyright_notice_email_intake_recommendation_runs WHERE id = $1`,
    [runId],
  )
  return rows[0] ?? null
}

/** Seeds one run row; a failed run is terminal, any other is active. */
export async function insertTestCopyrightAiRun(
  table: RunTable,
  subjectId: string,
  id: string,
  failed: boolean,
) {
  await write(
    table === COPYRIGHT_AI_RUN_TABLES.appeal
      ? `/* insertTestCopyrightAiRun */ INSERT INTO copyright_notice_appeal_recommendation_runs
          (id, copyright_notice_submission_id, failed_at) VALUES ($1, $2, $3)`
      : table === COPYRIGHT_AI_RUN_TABLES.guidance
        ? `/* insertTestCopyrightAiRun */ INSERT INTO copyright_notice_submission_guidance_runs
          (id, copyright_notice_submission_id, failed_at) VALUES ($1, $2, $3)`
        : `/* insertTestCopyrightAiRun */ INSERT INTO copyright_notice_email_intake_recommendation_runs
          (id, copyright_notice_email_intake_receipt_id, failed_at) VALUES ($1, $2, $3)`,
    [id, subjectId, failed ? new Date() : null],
  )
}

/** Newest run of a subject, whatever its status; undefined when none was admitted. */
async function readLatestTestRunId(table: RunTable, subjectId: string) {
  const { rows } = await read<{ id: string }>(
    table === COPYRIGHT_AI_RUN_TABLES.appeal
      ? `/* readLatestTestRunId */ SELECT id FROM copyright_notice_appeal_recommendation_runs
          WHERE copyright_notice_submission_id = $1 ORDER BY id DESC LIMIT 1`
      : table === COPYRIGHT_AI_RUN_TABLES.guidance
        ? `/* readLatestTestRunId */ SELECT id FROM copyright_notice_submission_guidance_runs
          WHERE copyright_notice_submission_id = $1 ORDER BY id DESC LIMIT 1`
        : `/* readLatestTestRunId */ SELECT id FROM copyright_notice_email_intake_recommendation_runs
          WHERE copyright_notice_email_intake_receipt_id = $1 ORDER BY id DESC LIMIT 1`,
    [subjectId],
  )
  return rows[0]?.id
}

export const readLatestTestGuidanceRunId = (submissionId: string) =>
  readLatestTestRunId(COPYRIGHT_AI_RUN_TABLES.guidance, submissionId)

export const readLatestTestEmailRunId = (intakeId: string) =>
  readLatestTestRunId(COPYRIGHT_AI_RUN_TABLES.email, intakeId)

export const readLatestTestAppealRunId = (submissionId: string) =>
  readLatestTestRunId(COPYRIGHT_AI_RUN_TABLES.appeal, submissionId)

/** Applies a raw timestamp assignment so a test can prove the run CHECK constraints reject it. */
export async function setTestCopyrightAiRunTimestamps(
  table: RunTable,
  runId: string,
  assignment: 'completed_at = now()' | 'failed_at = now(), expired_at = now()',
) {
  await write(
    sql`/* setTestCopyrightAiRunTimestamps */ UPDATE `
      .append(
        table === COPYRIGHT_AI_RUN_TABLES.appeal
          ? 'copyright_notice_appeal_recommendation_runs'
          : table === COPYRIGHT_AI_RUN_TABLES.guidance
            ? 'copyright_notice_submission_guidance_runs'
            : 'copyright_notice_email_intake_recommendation_runs',
      )
      .append(
        assignment === 'completed_at = now()'
          ? ' SET completed_at = now()'
          : ' SET failed_at = now(), expired_at = now()',
      )
      .append(sql` WHERE id = ${runId}`),
  )
}
