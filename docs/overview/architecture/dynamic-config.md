# Dynamic Config

Dynamic Config separates runtime value storage from the product policy that governs configuration.
The `valkyries` package owns reusable registry and validation primitives, while the admin service
composes them with the application's product namespaces and authorization rules.

PostgreSQL holds the values that administrators saved, in `dynamic_configuration_values`. Valkey holds
a copy, because services read settings on almost every request and learn about a change through
pub/sub.

- **Saving:** one statement writes the values and their history entry, and only when the saved values
  are still the ones the change was checked against. The new values are then copied to Valkey.
- **When Valkey loses fields:** each service fills them from PostgreSQL when it starts or refreshes. If
  PostgreSQL is down at that moment, the service keeps trying until it answers.
- **When the copy to Valkey fails:** the change is saved but not in effect, and the API says so.
  Opening the namespace in the admin page sends the saved values again.

A field that nobody has saved uses the default in the code. Write settings only through the admin
service: a value written straight to Valkey is lost with it.

Environment variables remain appropriate for credentials, deployment origins, ports, build-time
public identifiers, and test controls. Dynamic Config is intended for runtime behavior that can be
changed without redeploying. The [local environment variable guide](../../development/local-env-vars.md)
helps identify candidates for that boundary.

Before changing environment-variable or Dynamic Config usage, run the
[`./dev/config-inventory`](../../overview/infrastructure/environment-variables.md) command to review the
repository's current configuration inventory.

## Related

- [Services architecture](services/README.md)
- [Feature flags](feature-flags.md)
