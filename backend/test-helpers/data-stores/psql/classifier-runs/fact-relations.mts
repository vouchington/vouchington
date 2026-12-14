import { read } from '../../../../data-stores/psql/index.mts'
import { applyTopicFactRelations } from '../../../../services/classifiers/topic-fact-relations.mts'
import {
  readActiveSubjectTopicRelations,
  readRelatedSubjectTopicIds,
} from '../../../../services/classifiers/topic-relation-facts.mts'
import { runClassifierBorrowedTestTransaction } from '../classifier-borrowed-transactions.mts'
import type { TopicRelationSubject } from './subject-topic-relations.mts'

/** Applies an agent's reported topics as add-only relations, committed when it returns. */
export function applyFactRelationsForTest(
  sharedActorId: string,
  topicIds: readonly string[],
  candidateTopicIds: readonly string[],
  subject: TopicRelationSubject,
) {
  return runClassifierBorrowedTestTransaction(
    transaction =>
      applyTopicFactRelations({ subject, sharedActorId, topicIds, candidateTopicIds }, transaction),
    { commit: true },
  )
}

/** Calls readRelatedSubjectTopicIds with a caller-supplied table name for validation tests. */
export function readRelatedSubjectTopicIdsForTest(
  relationTable: string,
  subjectId: string,
  topicIds: readonly string[],
) {
  return readRelatedSubjectTopicIds(read, relationTable, subjectId, topicIds)
}

/** Calls readActiveSubjectTopicRelations with a caller-supplied table name for validation tests. */
export function readActiveSubjectTopicRelationsForTest(
  relationTable: string,
  subjectId: string,
  topicIds: readonly string[],
) {
  return readActiveSubjectTopicRelations(read, relationTable, subjectId, topicIds)
}
