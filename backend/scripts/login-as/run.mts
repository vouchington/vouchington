import { runLocal } from './local.mts'

if (import.meta.main) {
  await runLocal(process.env, async () => {
    const { loginAs } = await import('./login.mts')
    await loginAs()
  }).catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : 'login-as failed')
    process.exitCode = 1
  })
}
