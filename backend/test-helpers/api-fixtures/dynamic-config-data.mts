/**
 * What a refused `vote-weight-config` save returns in `current`. The namespace's validator reads
 * every setting, so all of them come back: the two thresholds another admin changed and the rest at
 * their defaults. The dynamic config API test compares the server's response with these values.
 */
export const voteWeightConflictCurrent = {
  multiplier_mfa: 1.5,
  multiplier_has_oauth: 1.5,
  multiplier_2_plus_oauth: 2,
  multiplier_oauth_1_year: 1.5,
  multiplier_oauth_5_years: 3,
  multiplier_account_30_days: 2,
  multiplier_account_1_year: 2,
  multiplier_account_2_years: 2,
  multiplier_account_5_years: 2,
  weight_new_account: 0.01,
  threshold_7_days_ms: 1_728_000_000,
  threshold_30_days_ms: 3_456_000_000,
  threshold_1_year_ms: 31_536_000_000,
  threshold_2_years_ms: 63_072_000_000,
  threshold_5_years_ms: 157_680_000_000,
  multiplier_plus: 50,
  multiplier_pro: 200,
  multiplier_admin: 10_000,
}
