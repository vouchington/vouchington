/** Project the validated public experience filters into the shared post search options. */
export function postExperienceFilters(result: unknown, scoreRange: unknown) {
  return {
    ...(typeof result === 'string' && { experience_result: result }),
    ...(typeof scoreRange === 'string' && { experience_credit_score_range: scoreRange }),
  }
}
