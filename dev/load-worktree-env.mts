import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { loadEnvFile } from 'node:process'

// Agent shells do not keep variables between commands, so `source .env` rarely reaches the next
// one. A shell that already selects a database keeps its whole environment.
export function loadWorktreeEnv(root: string): void {
  const path = resolve(root, '.env')
  if (process.env.CI || process.env.DATABASE_URL || !existsSync(path)) return
  loadEnvFile(path)
}
