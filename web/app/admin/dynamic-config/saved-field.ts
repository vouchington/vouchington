import onError from '@/lib/on-error'
import type { useTranslations } from '@/lib/i18n/use-translations'
import {
  fetchDynamicConfigNamespace,
  fetchDynamicConfigNamespaceHistory,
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

export async function readSavedHistory(namespace: string, t: ReturnType<typeof useTranslations>) {
  try {
    return (await fetchDynamicConfigNamespaceHistory(namespace)).history
  } catch (err) {
    onError(err, {
      fallback: t('extracted.communities.communityAgentPromptHistory.failedToLoadHistory_eeddd17d'),
      tags: { form: 'admin-dynamic-config' },
    })
    return undefined
  }
}
