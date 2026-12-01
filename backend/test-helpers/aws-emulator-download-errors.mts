/** The download failed for good; the message names the URL, the cause, and the attempts made. */
export class AwsEmulatorDownloadError extends Error {
  override readonly name = 'AwsEmulatorDownloadError'
  readonly url: string
  readonly attempts: number
  readonly maxAttempts: number
  readonly reason: string

  constructor(
    url: string,
    attempts: number,
    maxAttempts: number,
    reason: string,
    options: { cause: unknown },
  ) {
    super(
      `AWS Emulator download failed after ${attempts} of ${maxAttempts} attempts: ${url}: ${reason}`,
      options,
    )
    this.url = url
    this.attempts = attempts
    this.maxAttempts = maxAttempts
    this.reason = reason
  }
}

/**
 * The last attempt's package came back with a digest other than the pinned one. `actuals` holds
 * the digest of every attempt that reached verification; an attempt that failed earlier has none.
 */
export class AwsEmulatorDigestMismatchError extends Error {
  override readonly name = 'AwsEmulatorDigestMismatchError'
  readonly expected: string
  readonly actuals: readonly string[]
  readonly attempts: number
  readonly maxAttempts: number

  constructor(
    expected: string,
    actuals: readonly string[],
    attempts: number,
    maxAttempts: number,
    options: { cause: unknown },
  ) {
    super(
      `AWS Emulator download failed after ${attempts} of ${maxAttempts} attempts: package digest expected ${expected}, got ${actuals.join(' then ')}`,
      options,
    )
    this.expected = expected
    this.actuals = actuals
    this.attempts = attempts
    this.maxAttempts = maxAttempts
  }
}

/**
 * The package reports a digest mismatch as a plain Error with no code, so this is the one place
 * that recognizes it by message; everything else sees `AwsEmulatorDigestMismatchError`. A reworded
 * message stops matching and the mismatch is then not retried, so this fails closed. Match on the
 * type instead once vouchington/vouchington-platform#658 ships a typed mismatch error.
 */
export function parseDigestMismatch(
  err: unknown,
): { actual: string; expected: string } | undefined {
  if (!(err instanceof Error)) return undefined
  const match = /^AWS Emulator package digest (\w+) does not match pinned (\w+)$/.exec(err.message)
  return match?.[1] === undefined || match[2] === undefined
    ? undefined
    : { actual: match[1], expected: match[2] }
}
