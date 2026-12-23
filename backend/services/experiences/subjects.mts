import { write, type TransactionQuery } from '@data-stores/psql'
import { grantedFinancialMembershipSql } from '@services/individuals-households/financial-access'
import { getOrCreateIndividual } from '@services/individuals-households/individuals/individuals'
import { householdLimitsMaxValues } from '@services/individuals-households/household-limits-config'
import type { PrivateUser } from '@services/users/types'
import type { Post } from '@voucha/types/entities/post'
import assert from 'http-assert'
import sql from 'sql-template-strings'

export type ExperienceSubject = { individualId: string; membershipId: string | null }
type SubjectLabel = { individual_id: string; name: string | null }
/** `awaiting_financial_access` is true for a member with an account who has not allowed access. */
type SubjectOption = SubjectLabel & { awaiting_financial_access: boolean }

const maxSubjects =
  householdLimitsMaxValues.max_households_per_user *
  householdLimitsMaxValues.max_members_per_household

export async function listExperienceSubjects(currentUser: PrivateUser): Promise<SubjectOption[]> {
  const statement = sql`/* listExperienceSubjects */
    SELECT member.individual_id,
      COALESCE(subject.username, MIN(NULLIF(TRIM(member.relationship), ''))) AS name,
      subject.id IS NOT NULL AND subject.deleted_at IS NULL AND NOT EXISTS (`.append(
    grantedFinancialMembershipSql({
      ownerUserId: sql`${currentUser.id}`,
      subjectIndividualId: sql`member.individual_id`,
    }),
  ).append(sql`) AS awaiting_financial_access
    FROM users author
    JOIN households household ON household.owner_user_id = author.id
    JOIN household_members member ON member.household_id = household.id
    LEFT JOIN users subject ON subject.individual_id = member.individual_id
    WHERE author.id = ${currentUser.id}
      AND member.individual_id IS DISTINCT FROM author.individual_id
    GROUP BY member.individual_id, subject.id, subject.username, subject.deleted_at
    ORDER BY name ASC NULLS LAST, member.individual_id ASC
    LIMIT ${maxSubjects}`)
  const { rows } = await write<SubjectOption>(statement)
  return rows
}

export async function resolveExperienceSubject(
  currentUser: PrivateUser,
  subjectIndividualId: string | undefined,
  query: TransactionQuery,
): Promise<ExperienceSubject> {
  const individual = await getOrCreateIndividual(currentUser, { query })
  assert(individual, 404, 'Experience author not found')
  if (subjectIndividualId === undefined || subjectIndividualId === individual.id) {
    return { individualId: individual.id, membershipId: null }
  }
  const {
    rows: [membership],
  } = await query<{ id: string }>(sql`/* resolveExperienceSubject */
    SELECT member.id
    FROM household_members member
    JOIN households household ON household.id = member.household_id
    WHERE household.owner_user_id = ${currentUser.id}
      AND member.individual_id = ${subjectIndividualId}
    ORDER BY member.id ASC
    LIMIT 1`)
  assert(membership, 404, 'Experience subject not found')
  return { individualId: subjectIndividualId, membershipId: membership.id }
}

export async function getPrivateExperienceSubject(
  currentUser: PrivateUser | null,
  post: Pick<Post, 'id' | 'post_type' | 'created_by_id'>,
) {
  if (
    !currentUser ||
    post.post_type !== 'experience' ||
    (currentUser.id !== post.created_by_id && !currentUser.roles.includes('administrator'))
  )
    return undefined
  const {
    rows: [subject],
  } = await write<SubjectOption & { is_self: boolean }>(
    sql`/* getPrivateExperienceSubject */
      SELECT experience.subject_individual_id AS individual_id,
        COALESCE(subject.username, NULLIF(TRIM(member.relationship), '')) AS name,
        experience.subject_household_member_id IS NULL AS is_self,
        experience.subject_household_member_id IS NOT NULL
          AND subject.id IS NOT NULL AND subject.deleted_at IS NULL AND NOT EXISTS (`.append(
      grantedFinancialMembershipSql({
        ownerUserId: sql`post.created_by_id`,
        subjectIndividualId: sql`experience.subject_individual_id`,
      }),
    ).append(sql`) AS awaiting_financial_access
      FROM experiences experience
      JOIN posts post ON post.id = experience.post_id
      LEFT JOIN users subject ON subject.individual_id = experience.subject_individual_id
      LEFT JOIN household_members member ON member.id = experience.subject_household_member_id
      WHERE experience.post_id = ${post.id}
        AND experience.subject_individual_id IS NOT NULL
        AND (post.created_by_id = ${currentUser.id} OR ${currentUser.roles.includes('administrator')})
      LIMIT 1`),
  )
  return subject ?? null
}
