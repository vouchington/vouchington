import onError from '@modules/on-error'
import { repairPublishedFields } from './publish.mts'
import { applyDynamicConfigUpdate } from './update.mts'
import { read } from '@data-stores/psql'
import {
  type DynamicConfigFields,
  toAdminNamespaceSummary,
  toAdminNamespaceView,
  type DynamicConfigNamespace,
  type DynamicConfigNamespaceSummary,
} from '@vouchington/dynamic-config'
import { DynamicConfigValidationError, getChangedFields } from 'valkyries/dynamic-config'
import { getDynamicConfigAdminWorkLimit } from './work-limits.mts'
import sql from 'sql-template-strings'
import { currentUserCanAccessDynamicConfigNamespace } from './authorization.mts'
import { dynamicConfigRegistry } from './registry.mts'
import type {
  DynamicConfigHistoryEntry,
  DynamicConfigUpdateResult,
  DynamicConfigUser,
} from './types.mts'

export function listDynamicConfigNamespaces(
  currentUser: DynamicConfigUser,
): DynamicConfigNamespaceSummary[] {
  return dynamicConfigRegistry.entries.flatMap(entry => {
    const summary = toAdminNamespaceSummary(entry, {
      can_view: currentUserCanAccessDynamicConfigNamespace(currentUser, entry, 'view'),
      can_update: currentUserCanAccessDynamicConfigNamespace(currentUser, entry, 'update'),
    })
    return summary.can_view ? [summary] : []
  })
}

export async function getDynamicConfigNamespace(
  currentUser: DynamicConfigUser,
  namespace: string,
): Promise<DynamicConfigNamespace | null> {
  const entry = dynamicConfigRegistry.get(namespace)
  if (!entry || !currentUserCanAccessDynamicConfigNamespace(currentUser, entry, 'view')) {
    return null
  }

  await entry.config.waitForInitialization()
  try {
    await repairPublishedFields(entry)
  } catch (err) {
    // Show the values in effect even when the saved ones cannot be read or copied.
    onError(err instanceof Error ? err : new Error(String(err)))
  }
  return toAdminNamespaceView(entry, {
    can_view: true,
    can_update: currentUserCanAccessDynamicConfigNamespace(currentUser, entry, 'update'),
  })
}

export async function updateDynamicConfigNamespace(
  currentUser: DynamicConfigUser,
  namespace: string,
  changes: Record<string, unknown>,
  calibration?: {
    setId: string
    size: number
    predicted: number
    relevant: number
    precision: number
    recall: number
  },
  expected?: DynamicConfigFields,
): Promise<DynamicConfigUpdateResult | null> {
  const entry = dynamicConfigRegistry.get(namespace)
  if (!entry || !currentUserCanAccessDynamicConfigNamespace(currentUser, entry, 'update')) {
    return null
  }

  await entry.config.waitForInitialization()
  if (namespace === 'copyright' && 'automaticProvisionalWithholdingSince' in changes) {
    throw new DynamicConfigValidationError(
      'automaticProvisionalWithholdingSince is managed by the switch',
    )
  }
  const changed = await applyDynamicConfigUpdate(currentUser.id, entry, changes, {
    expected,
    historyFields: calibration && {
      calibrationSetId: calibration.setId,
      calibrationSize: calibration.size,
      calibrationPredicted: calibration.predicted,
      calibrationRelevant: calibration.relevant,
      calibrationPrecision: calibration.precision,
      calibrationRecall: calibration.recall,
    },
  })

  return {
    changed,
    namespace: toAdminNamespaceView(entry, {
      can_view: true,
      can_update: true,
    }),
  }
}

export async function listDynamicConfigNamespaceHistory(
  currentUser: DynamicConfigUser,
  namespace: string,
): Promise<DynamicConfigHistoryEntry[] | null> {
  const entry = dynamicConfigRegistry.get(namespace)
  if (!entry || !currentUserCanAccessDynamicConfigNamespace(currentUser, entry, 'view')) {
    return null
  }

  const { rows } = await read<{
    id: string
    configuration_key: string
    revised_by_id: string | null
    changed_by_user_id: string | null
    changed_by_username: string | null
    previous_fields: Record<string, unknown> | null
    next_fields: Record<string, unknown> | null
    created_at: Date
  }>(sql`/* listDynamicConfigNamespaceHistory */
    SELECT
      dcl.id,
      dcl.configuration_key,
      dcl.revised_by_id,
      users.id AS changed_by_user_id,
      users.username AS changed_by_username,
      (SELECT COALESCE(jsonb_object_agg(key, value -> 'before'), '{}'::jsonb) FROM jsonb_each(dcl.changes)) AS previous_fields,
      (SELECT COALESCE(jsonb_object_agg(key, value -> 'after'), '{}'::jsonb) FROM jsonb_each(dcl.changes)) AS next_fields,
      dcl.created_at
    FROM dynamic_configuration_revisions dcl
    LEFT JOIN users ON users.id = dcl.revised_by_id AND users.deleted_at IS NULL
    WHERE dcl.configuration_key = ${namespace}
    ORDER BY dcl.id DESC
    LIMIT ${getDynamicConfigAdminWorkLimit('namespace_history_rows')}
  `)

  return rows.map(row => {
    const previousFields = row.previous_fields ?? {}
    const nextFields = row.next_fields ?? {}
    return {
      id: row.id,
      namespace: row.configuration_key,
      changed_by: row.changed_by_user_id
        ? {
            id: row.changed_by_user_id,
            username: row.changed_by_username,
          }
        : null,
      previous_fields: previousFields,
      next_fields: nextFields,
      changed_fields: getChangedFields(previousFields, nextFields),
      created_at: row.created_at.toISOString(),
    }
  })
}
