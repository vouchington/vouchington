import { enqueueCommunityLifecycleNotificationPush } from '@services/notifications/create-community-lifecycle-notification'
import { beginTransaction, write, type TransactionQuery } from '@data-stores/psql'
import sql from 'sql-template-strings'
import assert from 'http-assert'
import type { ContentProvenance } from '@voucha/types/entities/content-provenance'
import { createCommunityApplicationNotifications } from '@services/notifications/create-community-application-notifications'
import { getCommunity } from '../get.mts'
import { getCommunityMember } from '../members/get.mts'
import { assertNotBanned } from '../bans/get.mts'
import { insertApplicationAnswers } from './answer-rows.mts'
import { assertApplicationAnswers } from './answers.mts'
import { getApplication } from './get.mts'
import { getPendingApplicationForUser } from './pending.mts'
import { applicationQuestionIdsMatch, getApplicationQuestions } from './questions.mts'
import type { CommunityApplication } from '../types.mts'

export async function createApplication(
  currentUserId: string,
  provenance: ContentProvenance,
  communityId: string,
  answers: Record<string, unknown>,
  message?: string,
): Promise<CommunityApplication> {
  await using query = await beginTransaction()
  const { application, notifications } = await insertApplication(
    query,
    currentUserId,
    provenance,
    communityId,
    answers,
    message,
  )
  await query.commit()
  await enqueueCommunityLifecycleNotificationPush(notifications)
  return application
}

/** The transaction owner enqueues the returned notifications after commit. */
export async function insertApplication(
  query: TransactionQuery,
  currentUserId: string,
  provenance: ContentProvenance,
  communityId: string,
  answers: Record<string, unknown>,
  message?: string,
) {
  const options = { query }
  const community = await getCommunity(communityId, options)
  assert(community, 404, 'Community not found')
  assert(!community.archived_at, 409, 'Archived communities cannot be updated')
  assert(community.visibility === 'private', 422, 'Applications are only for private communities')

  const questions = await getApplicationQuestions(communityId, options)
  // Malformed answers stay 422 ahead of the ban, member, and pending gates.
  assertApplicationAnswers(questions, answers)

  await assertNotBanned(communityId, currentUserId, options)

  const existing = await getCommunityMember(communityId, currentUserId, options)
  assert(!existing, 409, 'You are already a member of this community')

  const pending = await getPendingApplicationForUser(communityId, currentUserId, options)
  assert(!pending, 409, 'You already have a pending application for this community')

  const { rows } = await write<{ id: string }>(
    sql`/* createApplication */
      INSERT INTO community_applications (community_id, user_id, message, created_via, created_via_oauth_client_id)
      SELECT ${communityId}, ${currentUserId}, ${message ?? null}, ${provenance.createdVia}, ${provenance.oauthClientId}
      WHERE `.append(
      applicationQuestionIdsMatch(
        communityId,
        questions.map(question => question.id),
      ),
    ).append(sql`
      RETURNING id`),
    options,
  )
  const applicationId = rows[0]?.id
  assert(applicationId, 422, 'Application questions changed. Reload the form and try again.')
  await insertApplicationAnswers(applicationId, communityId, answers, options)
  const notifications = await createCommunityApplicationNotifications(
    query,
    communityId,
    currentUserId,
  )
  // Read back so the response carries the answers object rebuilt from the stored rows.
  return { application: (await getApplication(applicationId, options))!, notifications }
}
