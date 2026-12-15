import { clientApi } from './instance'
export const fields = {
  story_distance: 'Story clustering',
  topic_distance: 'Topic semantic search',
  spam_similarity: 'Spam duplicates',
  ban_evasion_similarity: 'Ban evasion',
  search_distance: 'Search ranking',
}
export type Field = keyof typeof fields
type Rate = { rate: number; confidence95: { low: number; high: number } }
export type Point = {
  threshold: number
  predicted: number
  correct: number
  relevant: number
  precision: Rate | null
  recall: Rate | null
  missedLimit: number
  missedThreshold: number
  cleared: number | null
}
export type Report = {
  rateScope: 'sample'
  current: number
  floor: number
  size: number
  limit: number | null
  topK: number | null
  suggestion: Point | null
  points: Point[]
  rows: {
    id: string
    label: string | null
    hint: boolean | null
    left_text: string
    right_text: string
    distance: number
    rank: number
    stale: boolean
  }[]
}
export type Change =
  | { action: 'read' | 'sample' }
  | { action: 'label'; id: string; label: 'same' | 'different' | 'skip' }
  | { action: 'apply'; threshold: number }
export function fetchCalibration(field: Field, change: Change) {
  const root = '/api/v1/embedding-calibration'
  switch (change.action) {
    case 'read':
      return clientApi.get<Report>(root, { searchParams: { field } })
    case 'sample':
      return clientApi.post<Report>(`${root}/samples`, { field })
    case 'label':
      return clientApi.post<Report>(`${root}/labels`, { field, id: change.id, label: change.label })
    case 'apply':
      return clientApi.post<Report>(`${root}/applied-thresholds`, {
        field,
        threshold: change.threshold,
      })
  }
}
