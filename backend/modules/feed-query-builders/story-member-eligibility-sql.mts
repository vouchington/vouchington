import sql, { type SQLStatement } from 'sql-template-strings'

/**
 * Joins independent eligibility filters into one predicate. An empty list accepts every member.
 * Callers build the filters for the member alias they pass to the story lookups, so one rule set
 * can answer both "is this row listed" and "is this member eligible to represent its story".
 */
export function andStoryMemberEligibility(filters: readonly SQLStatement[]): SQLStatement {
  if (!filters.length) return sql`TRUE`
  const predicate = sql``
  filters.forEach((filter, index) => {
    if (index > 0) predicate.append(sql` AND `)
    predicate.append(filter)
  })
  return predicate
}
