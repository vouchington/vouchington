/** Test baselines that switch off operational gates, so tests never wait on a production delay. */
export function operationalTestOverrides(key: string): Record<string, boolean | number> {
  if (key === 'dynamic-config:bloom-filter-config') {
    return { bookmarkBloomFilterEnabled: false, apiKeyBloomFilterEnabled: false }
  }
  if (key === 'dynamic-config:web-risk-config') return { enabled: false }
  // Zero disables the one-code-per-interval spacing. Its own tests override it with a real interval.
  if (key === 'dynamic-config:email-auth-limits-config') {
    return { code_request_min_interval_seconds: 0 }
  }
  return {}
}
