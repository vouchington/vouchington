import { spawn, type ChildProcess } from 'node:child_process'
import { once } from 'node:events'

// The CLI and Node coordinator may each be the only process sent SIGTERM. Forward it down
// the chain and let the coordinator finish cleanup before the CLI returns.
export async function runWebChild(
  command: string,
  args: string[],
  options: {
    cwd?: string
    env?: NodeJS.ProcessEnv
    setup?: () => Promise<() => Promise<void>>
  },
): Promise<{ status: number }> {
  let child: ChildProcess | undefined
  let interrupted = false
  function interrupt() {
    interrupted = true
    child?.kill()
  }
  process.on('SIGINT', interrupt)
  process.on('SIGTERM', interrupt)
  try {
    const teardown = await options.setup?.()
    try {
      // Setup writes the Worker origins and other runtime values to process.env.
      if (!interrupted) {
        child = spawn(command, args, {
          cwd: options.cwd,
          env: options.env ?? process.env,
          stdio: 'inherit',
        })
        await once(child, 'exit')
      }
    } finally {
      await teardown?.()
    }
    return { status: interrupted ? 1 : (child?.exitCode ?? 1) }
  } finally {
    process.off('SIGINT', interrupt)
    process.off('SIGTERM', interrupt)
  }
}
