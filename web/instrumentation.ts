export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { drainConnectionsOnServerClose } = await import('./drain-connections-on-server-close')
    drainConnectionsOnServerClose()
    await import('./sentry.server.config')
  }

  if (process.env.NEXT_RUNTIME === 'edge') {
    await import('./sentry.edge.config')
  }
}
