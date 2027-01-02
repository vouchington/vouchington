export const gracefulShutdownPeriodSeconds =
  Number(process.env.GRACEFUL_SHUTDOWN_PERIOD_SECONDS) || 10

/**
 * How long the API keeps serving after SIGTERM. OpenTofu sets it beside the ECS stop timeout, which
 * must be longer than this plus the graceful shutdown period. The default fits the 30 s ECS default.
 */
export const apiTrafficDrainSeconds = Number(process.env.API_TRAFFIC_DRAIN_SECONDS) || 15
