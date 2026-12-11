type TestReason = { changed_file?: string; via?: string[] }
type Plan = {
  changed_files?: string[]
  fallback_triggered?: boolean
  fallback_reason?: string | null
  selected_tests?: { test_file: string; reasons?: TestReason[] }[]
  warnings?: { type: string; file?: string; line?: number }[]
}

type Metrics = { wallTimeMs: number; exitCode: number }

export function describePlan(
  text: string | undefined,
  metrics: Metrics | null,
  selectedBySuite: Record<string, number> | null,
  executionReason: string | null,
) {
  let plan: Plan | undefined
  try {
    if (text !== undefined) plan = JSON.parse(text) as Plan
  } catch {
    // The publish step records the parse error as the full-suite execution reason.
  }
  const fallbackReason = plan?.fallback_reason ?? null
  const fallback = plan?.fallback_triggered ?? selectedBySuite === null
  const scoped = fallback && /^[^;]+; selected owning project tests$/.test(fallbackReason ?? '')
  const tests = Array.isArray(plan?.selected_tests) ? plan.selected_tests : []
  const selectionMode =
    typeof plan?.fallback_triggered !== 'boolean' || !Array.isArray(plan.selected_tests)
      ? 'unavailable'
      : fallback && !scoped
        ? 'full'
        : 'subset'
  const selectedTests =
    selectionMode === 'subset'
      ? [
          ...new Set(
            tests.flatMap(test => {
              return typeof test?.test_file === 'string'
                ? [test.test_file.replace(/^\.\//, '')]
                : []
            }),
          ),
        ].toSorted()
      : null
  const changedFiles = plan?.changed_files ?? null
  const fallbackTriggerFiles = new Set<string>()
  if (fallbackReason !== null) {
    for (const test of tests) {
      for (const reason of test?.reasons ?? []) {
        if (
          reason.changed_file &&
          (reason.via?.includes('Vitest setup fallback') ||
            reason.via?.includes('dependency configuration'))
        ) {
          fallbackTriggerFiles.add(reason.changed_file)
        }
      }
    }
    const namedTrigger = fallbackReason.match(/ trigger changed: (.+)$/)?.[1]
    if (namedTrigger && changedFiles?.includes(namedTrigger)) fallbackTriggerFiles.add(namedTrigger)
    if (fallbackTriggerFiles.size === 0) {
      for (const warning of plan?.warnings ?? []) {
        if (warning.type === 'test-config-fallback' && warning.file) {
          fallbackTriggerFiles.add(warning.file)
        }
      }
    }
  }
  return {
    fallback,
    fallbackReason: fallbackReason ?? executionReason,
    fallbackTriggerFiles: [...fallbackTriggerFiles].toSorted(),
    warnings: (plan?.warnings ?? []).map(({ type, file, line }) => ({
      type,
      file: file ?? null,
      line: line ?? null,
    })),
    plannerError:
      selectionMode === 'unavailable' && executionReason && metrics !== null
        ? { error: executionReason, exitCode: metrics.exitCode }
        : null,
    wallTimeMs: metrics?.wallTimeMs ?? null,
    changedFiles,
    selectionMode,
    selectedTests,
    plannedFiles: selectedTests?.length ?? null,
    selectedBySuite,
    executionReason,
  }
}
