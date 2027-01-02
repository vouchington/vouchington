export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { drainConnectionsOnServerClose } = await import('./drain-connections-on-server-close')
    drainConnectionsOnServerClose()
    // Before Sentry, so any wrapper it puts on a server's `emit` calls this one.
    const { logSlowPageRequests } = await import('./slow-request-log')
    logSlowPageRequests()
    await import('./sentry.server.config')
  }

  if (process.env.NEXT_RUNTIME === 'edge') {
    await import('./sentry.edge.config')
  }
}
