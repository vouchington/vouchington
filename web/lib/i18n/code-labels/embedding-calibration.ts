import type { MessageKey } from '@ts-shared/ui-messages'
import type { Field } from '@/lib/api/client/embedding-calibration'

export const CALIBRATION_FIELD_LABEL_KEYS: Record<Field, MessageKey> = {
  story_distance: 'evals.storyClustering',
  topic_distance: 'evals.calibration.topicSearch',
  spam_similarity: 'evals.calibration.spamDuplicates',
  ban_evasion_similarity: 'evals.calibration.banEvasion',
  search_distance: 'evals.calibration.searchRanking',
}

export const CALIBRATION_PAIR_LABEL_KEYS: Record<'same' | 'different' | 'skip', MessageKey> = {
  same: 'evals.calibration.same',
  different: 'evals.calibration.different',
  skip: 'evals.calibration.skip',
}
