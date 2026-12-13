import type { ExplainPlanCacheMode } from '@vouchington/explain-plan'
import type { TransactionQuery } from '@data-stores/psql'

export type BeforeExplain = (input: {
  text: string
  values: readonly unknown[]
  planCacheMode: ExplainPlanCacheMode
}) => Promise<void>

export type Capture = {
  name: string
  text: string
  values: readonly unknown[]
  scenarioId: string
  beforeExplain?: BeforeExplain
  captureIndex: number
  planCacheMode: ExplainPlanCacheMode
  localSettings?: Readonly<Record<string, string>>
  setupSql?: string
  transaction?: TransactionQuery
}
