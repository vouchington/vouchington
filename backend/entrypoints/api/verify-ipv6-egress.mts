// ECS one-off diagnostic task entry (`aws ecs run-task` + `containerOverrides`), invoked per the
// staging verification gate in
// docs/overview/infrastructure/README.md. IPv6-only
// tasks have no ECS Exec, and the distroless image has neither a shell nor `dig` — this replaces
// shelling out to those tools with the equivalent checks via Node's own dns/fetch, the same way
// migrate.mts replaces a psql shell session for the migration task. Checking logic lives in
// verify-ipv6-egress-task.mts and the files it imports; this file only ends the process.
import { runIpv6EgressTask } from './verify-ipv6-egress-task.mts'

// The Valkey client does not unref its socket, so without an explicit exit this
// one-off task would hang past its own evidence output (matches @data-stores/psql/migrate.mts's
// runAllMigrations, the other ECS one-off entrypoint that touches these same stores).
process.exit(await runIpv6EgressTask())
