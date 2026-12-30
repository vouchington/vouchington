# Authentication — Manual Testing Checklist

> This file is a QA checklist for manual authentication testing. For authentication architecture, see [auth-overview.md](../../overview/architecture/auth-overview.md). For security requirements, see [SECURITY.md](SECURITY.md). For which action buttons are visible to signed-out users, see [SIGNED_OUT_ACTIONS.md](../navigation/SIGNED_OUT_ACTIONS.md).

## Manual Testing Checklist

Prerequisites:

- Dev server running (`./dev/servers`)
- Test accounts for Facebook, X, GitHub, and LinkedIn
- The provider credentials under test configured in `~/voucha.env`
- Web uses the provider SDK/popup flow by default. To test the broker, enable the provider and client
  mode under the `oauth-authorization-broker` dynamic config key; every provider/mode field defaults
  to `false`
- For Facebook web sign-in, `NEXT_PUBLIC_FACEBOOK_APP_ID` set in `web/.env.local`

---

### Login page (`/login`)

- [ ] Page shows the email input and one button for each server-advertised provider
- [ ] Web providers use the SDK/popup flow; a provider whose web broker field is enabled does not
      depend on a browser SDK or runtime public client ID
- [ ] Disabling a provider's web broker field returns that provider to its SDK/popup flow

### Brokered provider login flow

A repeated provider callback may receive the existing completion handoff only when it carries the
same provider code or denial as the first callback. State alone does not authorize a handoff. This
preserves same-device double delivery while preventing a different callback from claiming the
first caller's completion credential.

1. Visit `/login` (logged out)
2. Click **Continue with Facebook**, **Continue with X**, **Continue with GitHub**, or **Continue with LinkedIn**
3. Confirm a blank popup opens synchronously, then navigates to the provider
4. Approve the provider authorization
5. Confirm the popup completes on the Vouchington callback page, closes, and the opener redirects to `/`
6. Confirm no provider code, access token, PKCE verifier, or completion credential is exposed to
   opener JavaScript
7. Confirm the username/avatar appears in the navbar
8. Repeat with provider denial and confirm the login page shows a retryable error
9. Repeat an already-completed callback and confirm it does not create another account or session
10. Lose the first terminal completion response, then confirm the callback page retries with the
    same path-scoped HttpOnly credential and relays the durable result exactly once
11. Confirm the opener acknowledges receipt of a terminal result before the popup consumes the
    completion credential; terminate the popup before receipt and confirm reload can replay, then
    lose only the backend acknowledgement after receipt and confirm the delivered result remains
    usable while the remaining credential expires with the authorization

### Provider identity and email sign-in

- [ ] A known provider account signs in to its connected user even when its provider email changes
- [ ] An unconnected provider account sharing a registered email returns a factual conflict code;
      sign in using the existing method, then connect the provider from account settings
- [ ] An email OTP for an address present only on a provider account creates a separate email
      identity; it does not sign in to that provider account's user
- [ ] Microsoft stores an email only when its validated identity token reports verified ownership
      for that token's email claim; Graph profile email alone does not qualify
- [ ] Facebook sign-in succeeds without treating its profile email as a verified address

### Native broker resume

1. Start Facebook, X, GitHub, or LinkedIn authentication in a native client
2. Background or terminate the app before approving the provider
3. Approve the provider authorization and reopen through the custom-scheme callback
4. Confirm the app restores the secure pending authorization and completes exactly once
5. Repeat after deleting the app-held proof and confirm the intercepted callback cannot complete
6. Repeat for an account that requires MFA and confirm the MFA attempt survives page recreation
   and app restart until verification succeeds; explicitly cancel and confirm restart does not
   reopen the challenge
7. Make secure callback persistence temporarily unavailable, then confirm retry claims the same
   delivered callback and explicit cancel discards it before a fresh authorization starts
8. Make secure MFA-result persistence temporarily unavailable, then confirm retry and cancel remain
   available for the same finalizing authorization
9. Force completion or identity refresh to fail, then confirm retry completes the same durable
   authorization and cancel clears it without restarting the app
10. Make secure storage temporarily unavailable during app initialization or resume, confirm the
    pending verifier or MFA result is retained, then restore storage and confirm resume recovers it
11. Make secure storage fail during explicit cancel, then confirm the native UI remains responsive,
    retains the pending authorization or MFA result, and a later cancel retry clears it
12. Lose the first successful response body, retry with its newly issued authenticated session, and
    confirm only that same device and durable result user can replay the completion
13. Submit two completion requests concurrently while signed out and confirm both responses use the
    same authenticated device and session IDs and only one active session is registered

### Email OTP login flow

1. Visit `/login` (logged out)
2. Enter your email address and click **Continue with email**
3. The form transitions to the verification code step — "Check your email for a verification code." toast appears
4. OAuth buttons are hidden while the verification code step is shown
5. Click **Back** and verify the email step returns with OAuth buttons visible again
6. Re-enter the email if needed, then type or paste the code from the email. The full code submits without a click
7. You are redirected to `/`

### Email login link deep link

1. Request an email OTP
2. Open the login email
3. Verify the email includes the full `/login?emailAddress=...&otp=...` URL in addition to the CTA button
4. Click the CTA or pasted URL
5. `/login` opens directly on the verification code step with the email address and OTP prefilled
6. The code stays prefilled until you click **Log in**; focus or tab visibility changes do not submit it
7. You are redirected to `/`

#### Error cases

- Enter an invalid/expired code → toast: "Invalid or expired verification code"
- Click **Back** on the code step → returns to email input, code is cleared, OAuth buttons reappear

### Connect a provider on identity page (`/my/identity`)

#### When not connected

1. Log in (via email OTP or test user API)
2. Visit `/my/identity`
3. Scroll to the Facebook, X, GitHub, or LinkedIn section
4. Click its connect button
5. Approve the provider popup
6. Confirm the section shows the provider identity with a "Connected" badge
7. Reload and confirm the connected state persists
8. Replay the completion and confirm it does not create a second connection. For Facebook, X, and
   GitHub, also confirm friend synchronization is scheduled only once; LinkedIn has no friend-sync
   enqueue path.

#### When already connected

1. Visit `/my/identity`
2. The provider section shows the connected identity and disconnect action
3. Disconnect the provider and confirm the section returns to its connection action

Disconnect immediately removes the account's authority and private provider data. Friend
recommendations stop using its earlier observations at the same boundary. Graph cleanup proceeds
in bounded background pages so a large friend list cannot prolong or roll back the disconnect;
reconnecting permits only newly observed friendships to appear.

### Already logged in redirect

1. Log in successfully
2. Visit `/login` directly
3. Should redirect to `/`

### Logout

1. Log out (via navbar or API call)
2. Visit `/my/identity` → redirected to `/login`
3. Reload `/login` after navbar logout → remain signed out

### Active sessions

1. Visit `/my/identity`
2. Verify the active sessions section shows each signed-in device
3. Click **Sign out** on the current device
4. The page routes to `/login`
5. Sign back in, then click **Sign out all devices**
6. The page routes to `/login`

### Account settings and staff assurance

- [ ] Changing an email address or primary, enrolling or removing a passkey or authenticator, and
      connecting or disconnecting a provider prompts for fresh authentication.
- [ ] Creating or rotating an API key at `/my/api-keys` prompts for fresh authentication, then
      finishes with the typed label and choices. Cancelling keeps them and creates nothing.
- [ ] Each new or rotated key emails the primary address. The email never holds the key or its
      label. Other devices stay signed in.
- [ ] Revoking a key asks for no confirmation. **Sign out all devices** does not revoke API keys.
- [ ] Deleting your account and allowing an app on the consent page prompt for fresh
      authentication. Cancelling keeps the typed phrase or the open request and changes nothing.
      Denying an app asks for no confirmation.
- [ ] A suspended member can still confirm their identity and delete their account. Their
      confirmation authorizes nothing else.
- [ ] Email re-authentication uses the current primary address before the change. A successful
      change notifies that prior address and signs other devices out while retaining this device.
- [ ] A previously used proof cannot authorize a second or concurrent settings change.
- [ ] An email-free provider account can confirm a change through a new roundtrip to its linked
      provider. A cached assertion, another provider account, or another session cannot supply that
      proof; the operation does not sign in or raise the session's MFA assurance.
- [ ] A passkey-only account can select a named owned credential for fresh confirmation, including
      a nonresident key. Confirmation does not silently grant staff authority.
- [ ] Removing an email or provider preserves a usable canonical email or configured login
      provider. An arbitrary enrolled authenticator is not replacement sign-in evidence.
- [ ] If one concurrent change signs another device out, that device cannot finish a pending
      provider attachment or mutate settings using an earlier proof.
- [ ] A failed mutation preserves its unused proof and leaves the prior primary and other devices
      unchanged; a committed change reports to the primary captured inside that same operation.
- [ ] An administrator or site moderator can enroll through account settings, then signs in with MFA
      before gaining that role's access. Enrollment alone leaves existing sessions without staff
      authority. Community moderator roles are not affected.
- [ ] Until then, app-shell pages, not standalone landing pages (`/@username` and `/@username/<slug>`), show what to do and link to
      `/my/identity`. Normal member access still works, and the account keeps its role.
- [ ] Staff OAuth consent fails without current-session MFA proof. API keys, and OAuth tokens for
      non-staff resources, carry no administrator or site moderator authority.
- [ ] An administrator or site moderator cannot remove the final verified factor, and neither role
      can be granted to an account without one.

## Related

- [OAuth broker switches](../../operations/oauth-authorization-broker-rollout.md) — per-provider
  method switches, rollback, and recovery verification
