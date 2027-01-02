import { useFullConsoleOutput } from '@ts-shared/utils/logger'

// Deployed recorders share the event throttle. Keep every occurrence visible locally.
export function shouldLogToConsole(reportable = true): boolean {
  return process.env.NODE_ENV !== 'test' && (reportable || useFullConsoleOutput())
}

// Some recorders send every event to Sentry but can recur on every job.
export function hourlyConsoleWarning() {
  const lastWarning = new Map<string, number>()
  return (key: string): boolean => {
    if (!shouldLogToConsole()) return false
    if (useFullConsoleOutput()) return true
    const now = Date.now()
    const last = lastWarning.get(key)
    if (last !== undefined && now - last < 60 * 60 * 1000) return false
    lastWarning.set(key, now)
    return true
  }
}
