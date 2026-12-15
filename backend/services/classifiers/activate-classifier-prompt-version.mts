import { beginTransaction } from '@data-stores/psql'
import { isUniqueViolation } from '@vouchington/postgres'

type ClassifierPromptActivationScope = {
  classifierId: string
  promptVersionId: string
}

type ClassifierPromptActivationResult =
  | { outcome: 'activated' }
  | { outcome: 'conflict'; reason: string }

/**
 * Retires the classifier's current active prompt version (if any) and activates an unactivated
 * draft in one transaction. The active-prompt unique partial index rejects competing concurrent
 * activations without taking row locks.
 */
export async function activateClassifierPromptVersion(
  actorId: string,
  scope: ClassifierPromptActivationScope,
): Promise<ClassifierPromptActivationResult> {
  try {
    await using transaction = await beginTransaction()
    const target = await transaction(
      `/* readClassifierPromptForActivation */
      SELECT p.id
      FROM classifiers c
      JOIN classifier_prompt_versions p ON p.classifier_id = c.id
      WHERE c.id = $1
        AND c.deleted_at IS NULL
        AND p.id = $2
        AND p.deleted_at IS NULL
        AND p.activated_at IS NULL
        AND p.deactivated_at IS NULL`,
      [scope.classifierId, scope.promptVersionId],
    )
    if (!target.rowCount) {
      return { outcome: 'conflict', reason: 'Prompt version cannot be activated' }
    }
    const retired = await transaction<{ deactivated_at: string }>(
      `/* retireActiveClassifierPromptVersion */
      UPDATE classifier_prompt_versions
      SET deactivated_at = GREATEST(clock_timestamp(), activated_at), updated_by_id = $2
      WHERE classifier_id = $1
        AND activated_at IS NOT NULL
        AND deactivated_at IS NULL
        AND deleted_at IS NULL
      RETURNING deactivated_at::text AS deactivated_at`,
      [scope.classifierId, actorId],
    )
    const handoffAt = retired.rows[0]?.deactivated_at ?? null
    const activated = await transaction(
      `/* activateClassifierPromptVersion */
      UPDATE classifier_prompt_versions
      SET activated_at = COALESCE($4::timestamptz, clock_timestamp()), updated_by_id = $3
      WHERE id = $1
        AND classifier_id = $2
        AND activated_at IS NULL
        AND deactivated_at IS NULL
        AND deleted_at IS NULL`,
      [scope.promptVersionId, scope.classifierId, actorId, handoffAt],
    )
    if (!activated.rowCount) {
      return { outcome: 'conflict', reason: 'Prompt version cannot be activated' }
    }
    await transaction.commit()
    return { outcome: 'activated' }
  } catch (err) {
    if (isActivePromptConflict(err)) {
      return { outcome: 'conflict', reason: 'Active prompt version changed concurrently' }
    }
    throw err
  }
}

function isActivePromptConflict(error: unknown): boolean {
  return (
    isUniqueViolation(error) &&
    'constraint' in error &&
    error.constraint === 'idx_classifier_prompt_versions__classifier_active'
  )
}
