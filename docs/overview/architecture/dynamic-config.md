# Dynamic Config

Dynamic Config separates runtime value storage from the product policy that governs configuration.
The `valkyries` package owns reusable registry and validation primitives, while the admin service
composes them with the application's product namespaces and authorization rules.

PostgreSQL holds the values that administrators saved, in `dynamic_configuration_values`. Valkey holds
a copy, because services read settings on almost every request and learn about a change through
pub/sub.

- **Saving:** one statement writes the values and their history entry, and only when the saved values
  are still the ones the change was checked against. The new values are then copied to Valkey.
- **When Valkey loses fields:** each service fills the saved ones from PostgreSQL when it starts or
  refreshes. If PostgreSQL is down at that moment, the service keeps trying until it answers.
- **When the copy to Valkey fails:** the change is saved but not in effect, and the API says so.
  Opening the namespace in the admin page sends the saved values again.

Write settings only through the admin service: a value written straight to Valkey is lost with it.

## Defaults

A default is used only when no value is set. The value of a field is:

1. the value in Valkey,
2. otherwise the saved value in PostgreSQL,
3. otherwise the default in the code.

Defaults are never stored in Valkey. For a field with no saved value, Valkey holds only a marker
(`__no-saved-value:{field}`), so that services do not ask PostgreSQL again on every refresh.

- **Changing a default takes effect on deploy** wherever nobody saved a value. No gate checks this, so
  treat the change as a change in behavior.
- **During a rollout,** old and new instances use different defaults.
- **Saving a value equal to the default:** a request that changes nothing saves nothing, so the field
  keeps following the default. The admin page sends one field at a time. A request that also changes
  another field saves every value it submits.

### One-time cleanup

Versions before this behavior stored defaults in Valkey, and those stored values win over a changed
default. In each environment that has run such a version, clear the stored dynamic config once,
**after every old instance is gone**, because an old instance stores the defaults again. Use one of:

- the Valkey admin page (`/admin/valkey`): flush the `dynamic-config` concern;
- `POST /api/v1/valkey/flush` with `{"concern":"dynamic-config"}`, as an administrator;
- `valkey-admin.mts flush dynamic-config --confirm "FLUSH <environment> VALKEY dynamic-config"`, where
  `<environment>` is `staging` or `production`.

Each service then restores the saved values from PostgreSQL at its next refresh, about a minute later.
A value that exists only in Valkey is lost.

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
