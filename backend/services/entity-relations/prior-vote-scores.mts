/**
 * RETURNING items that report the vote scores an UPDATE replaced, read from the row version the
 * UPDATE wrote over (PostgreSQL 18 `old`) rather than from a locking pre-select. Raw SQL text for
 * `SQLStatement.append`; it holds no input. The UPDATE's target must not be aliased `old`.
 */
export function returningPriorVoteScores(options: { sort: boolean }): string {
  return options.sort
    ? 'old.votes_score_net AS prior_votes_score_net, old.votes_score_sort AS prior_votes_score_sort'
    : 'old.votes_score_net AS prior_votes_score_net'
}
