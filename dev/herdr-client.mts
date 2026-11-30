import { execFileSync } from 'node:child_process'

type Json = Record<string, unknown>

/** Runs one herdr command and returns its parsed `result`. Throws `HerdrError` when herdr fails. */
export type HerdrRun = (args: readonly string[]) => Json

export class HerdrError extends Error {
  readonly code: string
  constructor(code: string, message: string, cause?: unknown) {
    super(message, { cause })
    this.name = 'HerdrError'
    this.code = code
  }
}

export function createHerdrRun(bin: string): HerdrRun {
  return args => {
    let stdout: string
    try {
      stdout = execFileSync(bin, [...args], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      })
    } catch (err) {
      const stderr = (err as { stderr?: unknown }).stderr
      const failure = parseJson(typeof stderr === 'string' ? stderr : '')?.error
      const code = field(failure, 'code')
      const message = field(failure, 'message')
      if (typeof message === 'string') {
        throw new HerdrError(typeof code === 'string' ? code : 'unknown', message, err)
      }
      throw new HerdrError('unavailable', `${bin} ${args.join(' ')} failed`, err)
    }
    // Some commands, such as `pane run`, print nothing on success.
    if (stdout.trim() === '') return {}
    const result = parseJson(stdout)?.result
    if (!isRecord(result)) {
      throw new HerdrError('invalid_response', `${bin} ${args.join(' ')} returned no result`)
    }
    return result
  }
}

export function parseJson(text: string): Json | undefined {
  try {
    const value: unknown = JSON.parse(text)
    return isRecord(value) ? value : undefined
  } catch {
    return undefined
  }
}

export function isRecord(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function field(value: unknown, ...path: string[]): unknown {
  let current = value
  for (const key of path) {
    if (!isRecord(current)) return undefined
    current = current[key]
  }
  return current
}

export function requireString(value: unknown, what: string): string {
  if (typeof value !== 'string' || value === '') {
    throw new HerdrError('invalid_response', `herdr returned no ${what}`)
  }
  return value
}

function isNotFound(error: unknown, code: string): boolean {
  return error instanceof HerdrError && error.code === code
}

/** The tab's label, or undefined when the tab no longer exists. */
export function tabLabel(herdr: HerdrRun, tabId: string): string | undefined {
  try {
    return requireString(field(herdr(['tab', 'get', tabId]), 'tab', 'label'), 'tab label')
  } catch (err) {
    if (isNotFound(err, 'tab_not_found')) return undefined
    throw err
  }
}

export function workspaceExists(herdr: HerdrRun, workspaceId: string): boolean {
  try {
    herdr(['workspace', 'get', workspaceId])
    return true
  } catch (err) {
    if (isNotFound(err, 'workspace_not_found')) return false
    throw err
  }
}

/** A pane is dead when nothing but its shell is in the foreground. */
export function paneIsDead(herdr: HerdrRun, paneId: string): boolean {
  const info = field(herdr(['pane', 'process-info', '--pane', paneId]), 'process_info')
  const shellPid = field(info, 'shell_pid')
  const foreground = field(info, 'foreground_processes')
  if (!Array.isArray(foreground)) return true
  return foreground.every(process => field(process, 'pid') === shellPid)
}
