# Oxford Claude tutor — private-use proxy

Never enter an Anthropic API key in GitHub Pages, chat, source code, or a backup. Use a dedicated Anthropic workspace/key, the lowest suitable workspace spending limit, and disable automatic credit reload if available. Enable MFA on GitHub, Cloudflare and Anthropic accounts. If a key was ever exposed, revoke it and create a new one.

## Deploy (no paid Anthropic calls during setup)

Requires Cloudflare, Node.js and Wrangler supporting SQLite Durable Objects. Prefer Workers Free if available for this configuration; verify plan and charges before deployment. From this directory:

```sh
npx wrangler@latest login
npx wrangler@latest deploy
npx wrangler@latest secret put ANTHROPIC_API_KEY
npx wrangler@latest secret put APP_ACCESS_TOKEN
```

Generate a new separate token locally with `openssl rand -hex 32` (64 lowercase hex characters); store it in your password manager. Paste it only at the APP_ACCESS_TOKEN prompt and Oxford's separate token field. Do not use the Claude key as the app token. The Worker refuses authenticated operations until explicitly enabled. After checking billing and deployment settings, enable with:

```sh
npx wrangler@latest secret put AI_ENABLED
```

Enter `yes` at the secret prompt. In Oxford settings, enter the deployed HTTPS workers.dev URL and separate token. The token is held in page memory only; re-enter after reload. The free health check verifies proxy auth/configuration, not Anthropic billing or key validity. First actual correction is billable; never run it without consent.

## Defense in depth

- Exact allowed origins, HTTPS, no browser-stored provider key, separate high-entropy bearer token. CORS is not authentication. A stolen bearer token can still be used until rotated; public GitHub Pages and browser extensions/same-origin scripts are trust risks.
- Fixed upstream endpoint, server-selected model, bounded request bytes and input fields, max 1600 output tokens, no automatic retries, no user-supplied model or system prompt. Never return upstream error bodies or secrets.
- One global SQLite Durable Object ledger reserves quota before each upstream request, using an atomic transaction. Maximum 6 reservations per rolling minute, 50 per Korea calendar day, 1000 per Korea calendar month. All regions and IPs share the same object. Failed or aborted calls consume a reservation; no refunds. If the binding, storage or reservation fails, do not call Anthropic. Preserve the object and namespace when redeploying; recreating it resets counts. These are provisional request caps, not exact dollar caps. Other keys/deployments are outside this ledger.
- Disable preview URLs; check for old deployments/routes using the same key. Do not deploy a second independent quota namespace with the same credential. The provider's workspace spend limit is a separate safeguard; billing controls may not stop instantly.
- Emergency stop: delete AI_ENABLED via `npx wrangler@latest secret delete AI_ENABLED`, or revoke the dedicated Anthropic key in its console (already-running calls may still be billed). Rotate APP_ACCESS_TOKEN if suspected compromised. Do not reset the quota to bypass a limit.
- Consider moving the app and proxy to a single protected origin behind Cloudflare Access with an allowlist and MFA for stronger identity-based protection; not configured by this repository. No patient data or sensitive content. No API calls on page load.
