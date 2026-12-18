import type { Step } from './workflow-cache-pnpm-parsing.mts'

// Require a standalone main guard in a flat conjunction so no alternative can bypass it.
function requiresMain(condition: unknown): boolean {
  if (typeof condition !== 'string') return false
  const expression = condition.trim().replace(/^\$\{\{([\s\S]*)\}\}$/u, '$1')
  return (
    !/[|(){}]/u.test(expression) &&
    expression
      .split('&&')
      .some(term => /^github\.ref\s*==\s*'refs\/heads\/main'$/u.test(term.trim()))
  )
}

export function cacheSaveViolations(owner: string, steps: Step[]): string[] {
  const violations: string[] = []
  for (const step of steps) {
    if (/^actions\/cache(?:\/save)?@/iu.test(step.uses ?? '') && !requiresMain(step.if))
      violations.push(`${owner}: cache saves must require github.ref == 'refs/heads/main'`)
  }
  return violations
}
