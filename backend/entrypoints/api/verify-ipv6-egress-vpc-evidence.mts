import { apiEgressProxyConfig } from '@services/api-egress-proxy'

export async function reportApiEgressProxyConfig(): Promise<void> {
  await apiEgressProxyConfig.waitForInitialization()
  const fields = apiEgressProxyConfig.getFields()
  console.log(JSON.stringify({ kind: 'api-egress-proxy-config', fields }))

  const disabledProviders: string[] = []
  for (const [provider, enabled] of Object.entries(fields)) {
    if (enabled !== true) disabledProviders.push(provider)
  }
  if (disabledProviders.length > 0) {
    throw new Error(`API egress proxy routes are disabled: ${disabledProviders.join(', ')}`)
  }
}
