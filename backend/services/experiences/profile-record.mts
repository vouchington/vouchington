import { beginTransaction } from '@data-stores/psql'
import { grantedFinancialMembershipSql } from '@services/individuals-households/financial-access'
import assert from 'http-assert'
import sql from 'sql-template-strings'

type ApprovedTopic = {
  individual_id: string
  topic_id: string
  topic_type: 'card' | 'rewards_program_status'
  earliest_application_date: string
  latest_application_date: string
}

function approvedTopicStatement(userId: string, postId: string) {
  // lock-reason: a member's withdrawal or removal committing before this save does; profile record
  // vs setHouseholdFinancialAccess and removeHouseholdMembership
  return sql`/* addApprovedExperienceToProfile:target */
    SELECT subject.individual_id, topic.id AS topic_id,
      experience.occurred_on::text AS earliest_application_date,
      CASE WHEN experience.occurred_precision = 'month'
        THEN (experience.occurred_on + INTERVAL '1 month' - INTERVAL '1 day')::date::text
        ELSE experience.occurred_on::text END AS latest_application_date,
      CASE WHEN topic.topic_type = 'card' THEN 'card' ELSE 'rewards_program_status' END AS topic_type
    FROM experiences experience
    JOIN posts post ON post.id = experience.post_id
    JOIN users subject ON subject.individual_id = experience.subject_individual_id
    JOIN post_experience_topics primary_topic
      ON primary_topic.post_id = experience.post_id AND primary_topic.order_index = 0
    JOIN topics topic ON topic.id = primary_topic.topic_id
    WHERE experience.post_id = ${postId}
      AND post.created_by_id = ${userId} AND post.deleted_at IS NULL
      AND subject.deleted_at IS NULL
      AND experience.template_key = 'credit_card'
      AND experience.attempt_key = 'apply' AND experience.outcome = 'approved'
      AND experience.occurred_on IS NOT NULL
      AND (
        topic.topic_type = 'card' OR EXISTS (
          SELECT 1 FROM rewards_program_status_topics status WHERE status.topic_id = topic.id
        )
      )
      AND topic.deleted_at IS NULL AND topic.merged_into_topic_id IS NULL
      AND (
        subject.id = ${userId} OR EXISTS (`.append(
    grantedFinancialMembershipSql({
      ownerUserId: userId,
      subjectIndividualId: sql`subject.individual_id`,
      membershipId: sql`experience.subject_household_member_id`,
    }),
  ).append(sql` FOR SHARE OF granting_member NOWAIT))
    LIMIT 1`)
}

export async function addApprovedExperienceToProfile(
  userId: string,
  postId: string,
): Promise<void> {
  try {
    await using query = await beginTransaction({ serializable: true })
    const {
      rows: [target],
    } = await query<ApprovedTopic>(approvedTopicStatement(userId, postId))
    assert(target, 404, 'Approved card experience not found')

    if (target.topic_type === 'card') {
      await query(sql`/* addApprovedExperienceToProfile:card */
        INSERT INTO individual_cards (individual_id, card_topic_id)
        SELECT ${target.individual_id}, ${target.topic_id}
        WHERE NOT EXISTS (
          SELECT 1 FROM individual_cards
          WHERE individual_id = ${target.individual_id} AND card_topic_id = ${target.topic_id}
            AND (
              closed_on IS NULL OR closed_on > CURRENT_DATE OR (
                closed_on >= ${target.earliest_application_date}::date
                AND (opened_on IS NULL OR opened_on <= ${target.latest_application_date}::date)
              )
            )
        )`)
    } else {
      await query(sql`/* addApprovedExperienceToProfile:status */
        INSERT INTO individual_rewards_program_statuses (individual_id, rewards_program_status_topic_id)
        SELECT ${target.individual_id}, ${target.topic_id}
        WHERE NOT EXISTS (
          SELECT 1 FROM individual_rewards_program_statuses
          WHERE individual_id = ${target.individual_id} AND rewards_program_status_topic_id = ${target.topic_id}
            AND (
              expires_on IS NULL OR expires_on >= CURRENT_DATE OR (
                expires_on >= ${target.earliest_application_date}::date
                AND (started_on IS NULL OR started_on <= ${target.latest_application_date}::date)
              )
            )
        )`)
    }
    await query.commit()
  } catch (err) {
    if (err instanceof Error && 'code' in err && (err.code === '40001' || err.code === '55P03')) {
      assert(false, 409, 'The experience subject is changing. Try again.')
    }
    throw err
  }
}
