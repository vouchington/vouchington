# Translation Catalog and Locale Checks

The normalized catalog is hand-maintained through `pnpm run localization:catalog --`; agents do not parse or edit its row JSON directly. `copies.json` owns descriptors, `aliases.json` owns consumer keys, and `translations/<locale>.json` owns locale text. Generated `routes.json` is route-selector membership, not authoring input. Native resources are produced from the typed native-consumer manifest into the separate native-client checkout. These checks guard the producer contract; the owning tests are under `ts-shared/ui-messages/` and `web/lib/i18n/__tests__/`.

After any rebase that touches `localization/catalog/`, run `pnpm run test:ts-shared` explicitly: a rebase can introduce catalog drift that surfaces only after many pushes. After changing the manifest or a catalog leaf it covers, also run `pnpm run native-localization:check`.
