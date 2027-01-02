import { logger } from '@ts-shared/utils/logger'

export function logBudgetDeferral(limit: number, deferred: number): void {
  if (deferred <= 0) return
  logger.info('Review dispute history cleanup exceeded its budget', {
    event: 'review_dispute_history_budget_exceeded',
    limit,
    deferred,
  })
}
