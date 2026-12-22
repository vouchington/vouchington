import onError from '@/lib/on-error'
import {
  fetchDynamicConfigNamespace,
  type DynamicConfigNamespace,
  type DynamicConfigFieldValue,
} from '@/lib/api/client/dynamic-config'

export function withField(
  prev: DynamicConfigNamespace,
  field: string,
  value: DynamicConfigFieldValue,
): DynamicConfigNamespace {
  return {
    ...prev,
    config: { ...prev.config, [field]: value },
    fields: prev.fields.map(item => (item.name === field ? { ...item, value } : item)),
  }
}

export async function readSavedNamespace(namespace: string) {
  try {
    return (await fetchDynamicConfigNamespace(namespace)).namespace
  } catch (err) {
    onError(err, {
      fallback: 'Failed to load dynamic config namespace',
      tags: { form: 'admin-dynamic-config' },
    })
    return undefined
  }
}
