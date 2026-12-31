const SAFE_CODE = /^[A-Za-z0-9_.:-]{1,64}$/
const SAFE_CLASS = /^[A-Za-z_$][A-Za-z0-9_$]{0,63}$/

export function useFullConsoleOutput(): boolean {
  return (process.env.NODE_ENV || 'development') === 'development' || !!process.env.CI
}

const CREDENTIAL =
  /sk-|AIza|bearer\s|authorization|api[_ -]?key\s*[:=]|key provided:|access_token|x-api-key\s+\S+|[A-Za-z0-9_-]{40}\.[A-Za-z0-9_-]{10}/i

const PROMPT_FIELD = /(?:prompt|messages|input|content|system)["']?\s*[:=]/i
const FIELD_PATH = /^(?:messages|system|tools|input|content)(?:\.[\w-]+)*:\s*/

// Identifier syntax alone cannot distinguish a field name from a user handle.
const PROVIDER_TERMS = new Set([
  'max_tokens',
  'max_output_tokens',
  'model',
  'messages',
  'content',
  'system',
  'input',
  'tools',
  'tool_choice',
  'input_schema',
  'output_config',
  'effort',
  'temperature',
  'low',
  'medium',
  'high',
  'xhigh',
  'max',
  'auto',
  'none',
  'any',
])

// Only simple, balanced quotes are safe to edit. Ambiguous boundaries suppress the line's text.
function redactQuotedValues(message: string, model: string) {
  const parts = message.split(/(['"`])/)
  let output = parts[0]!
  for (let i = 1; i < parts.length; i += 4) {
    const quote = parts[i]!
    const value = parts[i + 1]!
    if (parts[i + 2] !== quote || value.endsWith('\\')) return undefined
    const known = PROVIDER_TERMS.has(value) || (value === model && SAFE_CODE.test(value))
    output += known ? `${quote}${value}${quote}` : '[redacted]'
    output += parts[i + 3]!
  }
  return output
}

function providerExplanation(message: string | undefined, model: string) {
  if (!message) return {}
  // A validation path is safe to display. Check the entire message for credentials,
  // and only exempt the leading path from prompt-field detection.
  const explanation = message.replace(FIELD_PATH, '')
  if (
    CREDENTIAL.test(message) ||
    PROMPT_FIELD.test(explanation) ||
    (explanation !== message && /^["'{[]/.test(explanation))
  ) {
    return { providerMessageWithheld: true }
  }
  const redacted = redactQuotedValues(message, model)
  if (redacted === undefined) return { providerMessageWithheld: true }
  return { providerMessage: redacted.replace(/\s+/g, ' ').trim().slice(0, 300) }
}

function diagnosticIdentifier(value: unknown) {
  return typeof value === 'string' && SAFE_CODE.test(value) && !CREDENTIAL.test(value)
    ? value
    : undefined
}

// Only this report can add provider diagnostics. Ordinary Error.extra remains private.
export class EvalProviderFailure extends Error {
  readonly extra: Record<string, unknown>
  readonly #fields: Record<string, unknown>

  constructor(
    detail: {
      jobId: string
      stage: string
      provider: string
      model: string
      code: string
      status: number | undefined
    },
    diagnostics: {
      providerErrorType: unknown
      providerRequestId: unknown
      providerMessage: string | undefined
    },
  ) {
    const { jobId, stage, provider, model, code, status } = detail
    super(`Eval ${stage} failed (${status ?? code})`)
    const { providerErrorType, providerRequestId, providerMessage } = diagnostics
    this.extra = detail
    this.#fields = Object.freeze({
      ...consoleContext({ jobId, stage, provider, model, code, status }),
      providerErrorType: diagnosticIdentifier(providerErrorType),
      providerRequestId: diagnosticIdentifier(providerRequestId),
      ...providerExplanation(providerMessage, model),
    })
  }

  consoleFields() {
    return this.#fields
  }
}

export function formatConsoleError(error: Error): string {
  try {
    const projection = projectError(error, 0)
    const diagnostics = error instanceof EvalProviderFailure ? error.consoleFields() : undefined
    // Remove the entire message first: multiline messages can themselves contain `at ...` text.
    const heading = error.name
      ? error.message
        ? `${error.name}: ${error.message}`
        : error.name
      : error.message
    const stack = error.stack ?? ''
    const frames = (stack.startsWith(heading) ? stack.slice(heading.length) : '')
      .split('\n')
      .filter(line => /^\s+at\s(?:.+ \()?[^()\r\n]+:\d+:\d+\)?$/.test(line))
    return `${projection.name}: ${JSON.stringify({ ...projection, ...diagnostics, frames })}`
  } catch {
    return 'Error: [Unavailable error metadata]'
  }
}

type ErrorProjection = {
  name: string
  code?: string
  status?: number
  statusCode?: number
  cause?: ErrorProjection
}

function projectError(error: Error, depth: number): ErrorProjection {
  const fields = error as Error & { code?: unknown; status?: unknown; statusCode?: unknown }
  const name = SAFE_CLASS.test(error.name) ? error.name : error.constructor.name
  return {
    name: SAFE_CLASS.test(name) ? name : 'Error',
    ...(typeof fields.code === 'string' && SAFE_CODE.test(fields.code)
      ? { code: fields.code }
      : {}),
    ...(typeof fields.status === 'number' && Number.isFinite(fields.status)
      ? { status: fields.status }
      : {}),
    ...(typeof fields.statusCode === 'number' && Number.isFinite(fields.statusCode)
      ? { statusCode: fields.statusCode }
      : {}),
    ...(depth < 3 && error.cause instanceof Error
      ? { cause: projectError(error.cause, depth + 1) }
      : {}),
  }
}

/** Deployed recorders retain selected finite numbers and validated diagnostic identifiers. */
export function consoleContext(
  context: Record<string, unknown>,
  fullContext: Record<string, unknown> = context,
): Record<string, unknown> {
  if (useFullConsoleOutput()) return fullContext
  return Object.fromEntries(
    Object.entries(context).filter(
      ([, value]) =>
        (typeof value === 'number' && Number.isFinite(value)) ||
        (typeof value === 'string' && SAFE_CODE.test(value)),
    ),
  )
}
