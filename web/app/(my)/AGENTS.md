# Authenticated routes

- `(my)/layout.tsx` owns signed-out redirects. A page that must redirect when the API answers 401 uses
  `requestLoginHref()`; never build a `/login` address by hand. Pages needing users call `requireCurrentUser()` from `@/lib/auth/require-current-user`.
