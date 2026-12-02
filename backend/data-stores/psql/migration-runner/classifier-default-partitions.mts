import type { QueryExecutor } from '../types.mts'
import type { ClassifierResultTable } from './classifier-partition-catalog.mts'

export async function detachClassifierDefaultPartition(
  query: QueryExecutor,
  table: ClassifierResultTable,
): Promise<void> {
  switch (table) {
    case 'topic_classifier_results':
      await query(
        '/* createClassifierResultRange:detach */ ALTER TABLE topic_classifier_results DETACH PARTITION topic_classifier_results__default',
      )
      await query(
        '/* releaseDetachedCandidateReferences */ ALTER TABLE topic_classifier_results__default DROP CONSTRAINT fk_topic_classifier_results__batch_candidate',
      )
      return
    case 'story_classifier_results':
      await query(
        '/* createClassifierResultRange:detach */ ALTER TABLE story_classifier_results DETACH PARTITION story_classifier_results__default',
      )
      await query(
        '/* releaseDetachedCandidateReferences */ ALTER TABLE story_classifier_results__default DROP CONSTRAINT fk_story_classifier_results__batch_candidate',
      )
      return
    case 'community_prompt_classifier_results':
      await query(
        '/* createClassifierResultRange:detach */ ALTER TABLE community_prompt_classifier_results DETACH PARTITION community_prompt_classifier_results__default',
      )
      return
    case 'classifier_decision_batch_candidates':
      await query(
        '/* createClassifierResultRange:detach */ ALTER TABLE classifier_decision_batch_candidates DETACH PARTITION classifier_decision_batch_candidates__default',
      )
  }
}

export async function createClassifierDefaultPartition(
  query: QueryExecutor,
  table: ClassifierResultTable,
): Promise<void> {
  switch (table) {
    case 'topic_classifier_results':
      await query(
        '/* createClassifierResultRange:newDefault */ CREATE TABLE topic_classifier_results__default PARTITION OF topic_classifier_results DEFAULT',
      )
      return
    case 'story_classifier_results':
      await query(
        '/* createClassifierResultRange:newDefault */ CREATE TABLE story_classifier_results__default PARTITION OF story_classifier_results DEFAULT',
      )
      return
    case 'community_prompt_classifier_results':
      await query(
        '/* createClassifierResultRange:newDefault */ CREATE TABLE community_prompt_classifier_results__default PARTITION OF community_prompt_classifier_results DEFAULT',
      )
      return
    case 'classifier_decision_batch_candidates':
      await query(
        '/* createClassifierResultRange:newDefault */ CREATE TABLE classifier_decision_batch_candidates__default PARTITION OF classifier_decision_batch_candidates DEFAULT',
      )
  }
}
