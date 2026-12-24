import { staticCallProperties } from 'no-mistakes'

import type { DynamicConfigReference } from './types.mts'

const DEFINITION_CALLEE = 'DynamicConfig'
/** Add a new registry wrapper here, or its namespaces are reported as unregistered. */
const REGISTRY_CALLEES = ['defineDynamicConfigNamespace', 'defineBoundedWorkNamespace']
const REGISTRY_PREFIX = 'backend/services/dynamic-config-admin/registry'
const KEY_PREFIX = 'dynamic-config:'

/** Finds DynamicConfig constructor keys and admin registry namespaces, by file. */
export async function collectDynamicConfigReferences(
  root: string,
  files: readonly string[],
): Promise<Map<string, DynamicConfigReference[]>> {
  const references = new Map<string, DynamicConfigReference[]>()
  const [first, ...rest] = files.filter(
    file => file.endsWith('.mts') && !file.includes('.test.') && !file.includes('.mock.'),
  )
  if (!first) return references
  const { calls, incompleteFiles } = await staticCallProperties({
    root,
    files: [first, ...rest],
    callees: [{ name: DEFINITION_CALLEE }, ...REGISTRY_CALLEES.map(name => ({ name }))],
    properties: ['key', 'namespace'],
  })
  if (incompleteFiles.length > 0) {
    throw new Error(
      `Could not read DynamicConfig calls:\n${incompleteFiles
        .map(({ file, reason, message }) => `${file}: ${reason}: ${message}`)
        .join('\n')}`,
    )
  }
  const unreadableKeys = calls.filter(
    ({ callee, property, reason }) => callee === DEFINITION_CALLEE && property === 'key' && reason,
  )
  if (unreadableKeys.length > 0) {
    throw new Error(
      `DynamicConfig keys must be static strings in the same file:\n${unreadableKeys
        .map(({ file, line, reason }) => `${file}:${line}: ${reason}`)
        .join('\n')}`,
    )
  }
  for (const { file, callee, property, value } of calls) {
    // A registry wrapper passes its namespace through, so only its callers have a value.
    if (!value) continue
    const isDefinition = callee === DEFINITION_CALLEE
    if (property !== (isDefinition ? 'key' : 'namespace')) continue
    if (!isDefinition && !isRegistryFile(file)) continue
    const fileReferences = references.get(file) ?? []
    fileReferences.push(
      isDefinition
        ? { namespace: stripKeyPrefix(value), kind: 'definition' }
        : { namespace: value, kind: 'registry' },
    )
    references.set(file, fileReferences)
  }
  return references
}

function isRegistryFile(file: string): boolean {
  return file === `${REGISTRY_PREFIX}.mts` || file.startsWith(`${REGISTRY_PREFIX}-`)
}

function stripKeyPrefix(key: string): string {
  return key.startsWith(KEY_PREFIX) ? key.slice(KEY_PREFIX.length) : key
}
