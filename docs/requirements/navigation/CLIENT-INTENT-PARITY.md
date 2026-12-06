# Client Intent Parity

Web, Swift, and .NET expose the same product intent structure with platform-native chrome:

- Web shows intents in the header switcher and sidebar.
- Swift and .NET show product intents in native bottom/tab navigation.
- Staff-only intents are role-gated native directories, not WebView fallbacks.

The machine-readable contract is [`client-intent-parity.json`](client-intent-parity.json). Its
source of truth is the web `NAV_INTENTS` registry at
[`web/lib/navigation/intents/nav-intents.ts`](../../../web/lib/navigation/intents/nav-intents.ts).

This contract describes where an intent appears and who can see it. It does not establish that the
intent's workflows are functionally complete. Capability status and source/test evidence live in
the [client feature parity contract](../client-feature-parity.json).

## Contract Rules

- Native clients may group related web intents under one section only when the contract names that
  mapping explicitly. For example, referral links and web search share the native Discover section.
- Public `/user/:idOrUsername` profile routes belong to the `friends` intent but remain anonymous
  destinations. Native route resolution may exempt these destinations from the intent's auth gate
  without exposing the signed-in Friends shell or any `/my/*` route to signed-out users.
- Feature-flagged intents include a `featureFlag` property. Clients keep the intent in their
  catalog for parity but hide it unless the flag is enabled.

## Related

- [Client Parity Matrix](../CLIENT-PARITY-MATRIX.md) — functional-UI companion to this intent
  contract; tracks what users can actually _do_ on each native client vs. web
- [Client feature parity contract](../client-feature-parity.json) — machine-readable capability
  status, evidence, and active shared gap ownership
- [Navigation](NAVIGATION.md)
- [Signed-out Actions](SIGNED_OUT_ACTIONS.md)
