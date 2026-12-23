// Bun answers the bare specifier `undici` with a built-in stand-in that ignores dispatchers, so
// timeouts, the egress guardrail and SSRF address pinning would silently stop working (#4240).
// Backend code imports `undici/index.js`, which resolves to the installed package everywhere.

export type BundleInputs = Record<string, { imports: { path: string; external?: boolean }[] }>

/** Fails the build when a bundled module would get Bun's built-in `undici`. */
export function assertInstalledUndici(executable: string, inputs: BundleInputs): void {
  const offenders = Object.entries(inputs)
    .filter(([, input]) =>
      input.imports.some(({ path, external }) => external && path === 'undici'),
    )
    .map(([file]) => file)
  if (offenders.length > 0) {
    throw new Error(
      `${executable} would use Bun's built-in undici; import 'undici/index.js' in: ${offenders.join(', ')}`,
    )
  }
}
