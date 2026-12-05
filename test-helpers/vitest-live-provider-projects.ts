// Exact live-provider project exceptions, including the dispatch-only eval projects; keyless projects keep the normal host allowlist.
const LIVE_PROVIDER_PROJECTS = new Set([
  ...'anthropic,aws,lightpanda,openai,stripe'.split(',').map(name => `backend-${name}`),
  'backend-evals-anthropic',
])

export function isLiveProviderProject(): boolean {
  const worker = (
    globalThis as unknown as Record<string, { ctx?: { projectName?: string } } | undefined>
  )['__vitest_worker__']
  const projectName = worker?.ctx?.projectName
  return projectName !== undefined && LIVE_PROVIDER_PROJECTS.has(projectName)
}
